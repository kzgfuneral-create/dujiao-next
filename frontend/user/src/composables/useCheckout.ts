import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useCartStore, type CartItem } from '../stores/cart'
import { useBuyNowStore } from '../stores/buyNow'
import { useAppStore } from '../stores/app'
import { useUserAuthStore } from '../stores/userAuth'
import { guestOrderAPI, userOrderAPI, walletAPI, type CaptchaPayload } from '../api'
import { resolveCheckoutChannel } from '../utils/checkoutChannel'
import { debounceAsync } from '../utils/debounce'
import { type PageAlert } from '../utils/alerts'
import { amountToCents, basisPointsToPercent, centsToAmount, parseInteger, rateToBasisPoints } from '../utils/money'
import { buildSkuDisplayText, normalizeSkuId } from '../utils/sku'
import { refreshCartStockSnapshots, cartItemPurchaseLimit as itemPurchaseLimit, cartItemPurchaseMin as itemPurchaseMin } from '../utils/cartStock'
import { resolveAutoStockLimit } from '../utils/publicStock'
import { getImageUrl } from '../utils/image'
import { getAffiliateCode, getAffiliateVisitorKey } from '../utils/affiliate'
import { saveGuestOrderAuth } from '../utils/guestOrderAuth'
import { isManualFieldRequired } from '../utils/esimAddressExempt'
import { deriveGuestPhoneLast4 as deriveGuestPhoneLast4FromForm } from '../utils/guestPhoneLast4'
import { resolveCreateAndPayOutcome } from '../utils/paymentError'
import { withStoreLocaleQuery } from '../utils/paymentCheckoutLang'
import ImageCaptcha from '../components/captcha/ImageCaptcha.vue'
import TurnstileCaptcha from '../components/captcha/TurnstileCaptcha.vue'
import { useLocalized, useProductLabels } from './useProduct'

interface ManualFormField {
  key: string
  type: string
  required: boolean
  label?: Record<string, string>
  placeholder?: Record<string, string>
  regex?: string
  min?: number
  max?: number
  max_len?: number
  options: string[]
}

interface ManualFormProduct {
  itemKey: string
  productId: number
  title: any
  fields: ManualFormField[]
  skuCount: number
}

const CHECKOUT_DRAFT_STORAGE_KEY = 'checkout_draft'

interface CheckoutDraft {
  guestEmail: string
  manualFormData: Record<string, Record<string, any>>
}

const emptyCheckoutDraft = (): CheckoutDraft => ({
  guestEmail: '',
  manualFormData: {},
})

// 结算草稿持久化：切语言会重新挂载结算组件（语言包异步加载 + 路由重渲染），
// 只存在组件内的 ref 会随之清空，用户已填的邮箱、密码与人工交付信息全部丢失。
const loadCheckoutDraft = (): CheckoutDraft => {
  try {
    const raw = localStorage.getItem(CHECKOUT_DRAFT_STORAGE_KEY)
    if (!raw) return emptyCheckoutDraft()
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return emptyCheckoutDraft()
    const row = parsed as any
    return {
      guestEmail: typeof row.guestEmail === 'string' ? row.guestEmail : '',
      manualFormData:
        row.manualFormData && typeof row.manualFormData === 'object'
          ? (row.manualFormData as Record<string, Record<string, any>>)
          : {},
    }
  } catch {
    return emptyCheckoutDraft()
  }
}

const saveCheckoutDraft = (draft: CheckoutDraft) => {
  try {
    localStorage.setItem(CHECKOUT_DRAFT_STORAGE_KEY, JSON.stringify(draft))
  } catch {
    // 隐私模式下 localStorage 不可用时忽略
  }
}

const clearCheckoutDraft = () => {
  try {
    localStorage.removeItem(CHECKOUT_DRAFT_STORAGE_KEY)
  } catch {
    // 忽略存储异常
  }
}

/**
 * 结算页共享逻辑（classic + vault 双模板共用）。
 * 完整保留原 views/Checkout.vue 的行为，仅抽离为 composable。
 */
export function useCheckout() {
  const router = useRouter()
  const route = useRoute()
  const cartStore = useCartStore()
  const buyNowStore = useBuyNowStore()
  const appStore = useAppStore()
  const userAuthStore = useUserAuthStore()
  const { t } = useI18n()

  const { getLocalizedText, siteCurrency, formatPrice } = useLocalized()
  const { resolveWholesalePriceAmount } = useProductLabels()

  const isBuyNowMode = computed(() => route.query.mode === 'buynow')
  const cartItems = computed<CartItem[]>(() => {
    if (isBuyNowMode.value) {
      return buyNowStore.item ? [buyNowStore.item] : []
    }
    return cartStore.items
  })
  const totalItems = computed(() => cartItems.value.reduce((sum, item) => sum + item.quantity, 0))
  const couponCode = ref('')
  const normalizedCouponCode = computed(() => couponCode.value.trim())
  const submitting = ref(false)
  const error = ref('')
  const preview = ref<any>(null)
  const previewLoading = ref(false)
  const previewError = ref('')
  const previewRequestId = ref(0)
  const couponRefreshing = ref(false)
  const syncingStock = ref(false)
  const orderPaymentChannels = ref<any[]>([])
  const orderPaymentChannelsRequestId = ref(0)
  // 渠道接口是否已经返回过一次。空数组既可能是「还没加载」，也可能是「确实没有可用渠道」，
  // 必须用这个标记区分开，否则模板会把「还没加载」当成「没有渠道」渲染空状态。
  const orderPaymentChannelsLoaded = ref(false)

  // Payment state
  const selectedChannelId = ref<number | null>(null)
  // Once the buyer chooses, never silently substitute a different channel.
  const manuallySelected = ref(false)
  const useBalance = ref(false)
  const walletLoading = ref(false)
  const walletBalance = ref('0')
  // 平台规则：余额支付仅对分销代理开放，普通用户只走链上支付。
  const canPayWithBalance = ref(false)

  // 「暂无可用的支付方式」只能在渠道列表真正就绪后才允许渲染。
  //
  // 仅用 !!appStore.config 作为门槛是不够的：全局配置先到，但真正的渠道列表
  // 还要经过「购物车商品 paymentChannelIds 交集」和「金额区间」两道过滤，
  // 而这两道过滤依赖 preview 接口（另一个异步请求）。配置先到、preview 未到时，
  // 过滤结果会是空数组，页面就会先闪一句空状态、几秒后渠道才出现。
  //
  // 这里把「渠道数据是否就绪」单独算出来给模板当门槛：
  //   - 已登录：渠道来自 order-payment-channels 接口，用它自己的 loaded 标记
  //   - 未登录：渠道来自 config，但必须等 preview 到位（金额过滤需要订单金额）
  // 任一环节尚未就绪时都返回 false，模板就不会渲染空状态。
  const paymentChannelsReady = computed(() => {
    if (!appStore.config) return false
    if (userAuthStore.isAuthenticated) {
      return orderPaymentChannelsLoaded.value
    }
    // 游客：preview 还在飞，说明金额过滤尚未确定，视为未就绪。
    if (previewLoading.value) return false
    if (previewError.value) return true
    return preview.value !== null
  })

  // 兼容旧名字：模板里原来的 configReady 门槛改用 paymentChannelsReady。
  const configReady = computed(() => paymentChannelsReady.value)

  // Payment channels
  const paymentChannels = computed(() => {
    const list = userAuthStore.isAuthenticated
      ? orderPaymentChannels.value
      : appStore.config?.payment_channels
    if (!Array.isArray(list)) return []
    let filtered = list.filter((channel: any) => {
      const providerType = String(channel?.provider_type || '').toLowerCase()
      const channelType = String(channel?.channel_type || '').toLowerCase()
      if (providerType === 'epay') {
        return ['wechat', 'wxpay', 'alipay', 'qqpay'].includes(channelType)
      }
      return true
    })
    // 按购物车中商品允许的支付渠道交集过滤
    const items = cartItems.value
    if (items.length > 0) {
      let intersectionArr: number[] | null = null
      for (const item of items) {
        const ids = item.paymentChannelIds
        if (!Array.isArray(ids) || ids.length === 0) continue
        const idSet = new Set(ids.map(Number))
        if (intersectionArr === null) {
          intersectionArr = [...idSet]
        } else {
          intersectionArr = intersectionArr.filter((id) => idSet.has(id))
        }
      }
      if (intersectionArr !== null && intersectionArr.length > 0) {
        const allowedSet = new Set(intersectionArr)
        filtered = filtered.filter((ch: any) => allowedSet.has(Number(ch?.id)))
      } else if (intersectionArr !== null) {
        filtered = []
      }
    }
    return filtered.filter((ch: any) => !isChannelHiddenForAmount(ch))
  })

  const walletOnlyPayment = computed(() => !!appStore.config?.wallet_only_payment)
  // 分销白标店内后端会清零优惠券/促销/会员/批发等所有折扣（reseller 定价为固定加价），
  // 据此在结算页隐藏优惠券输入与恒为 0 的折扣预览行，避免买家填了无效优惠码。
  const isResellerTenant = computed(() => appStore.isResellerTenant)
  const showBalanceOption = computed(() => userAuthStore.isAuthenticated && canPayWithBalance.value)
  const expectedWalletPaidCents = computed(() => {
    if (!showBalanceOption.value || !useBalance.value) return 0
    const balance = amountToCents(walletBalance.value)
    const total = amountToCents(previewTotal.value)
    if (balance === null || total === null) return 0
    return Math.min(balance, total)
  })
  const expectedOnlinePayCents = computed(() => {
    const total = amountToCents(previewTotal.value)
    if (total === null) return 0
    return Math.max(total - expectedWalletPaidCents.value, 0)
  })
  const expectedWalletPaidDisplay = computed(() => formatPrice(centsToAmount(expectedWalletPaidCents.value), previewCurrency.value))
  const expectedOnlinePayDisplay = computed(() => formatPrice(centsToAmount(expectedOnlinePayCents.value), previewCurrency.value))
  const requiresOnlineChannel = computed(() => {
    if (!userAuthStore.isAuthenticated) return true
    if (!useBalance.value) return true
    return expectedOnlinePayCents.value > 0
  })

  const channelLimitMeta = (channel?: any) => {
    const minCents = amountToCents(String(channel?.min_amount ?? ''))
    const maxCents = amountToCents(String(channel?.max_amount ?? ''))
    return {
      minCents,
      maxCents,
      hasMin: minCents !== null && minCents > 0,
      hasMax: maxCents !== null && maxCents > 0,
      hideAmountOutRange: Boolean(channel?.hide_amount_out_range),
    }
  }

  const isChannelHiddenForAmount = (channel?: any) => {
    if (!channel?.hide_amount_out_range) return false
    if (!requiresOnlineChannel.value) return false
    const targetAmount = expectedOnlinePayCents.value
    if (targetAmount <= 0) return false
    const meta = channelLimitMeta(channel)
    const lessThanMin = meta.hasMin && meta.minCents !== null && targetAmount < meta.minCents
    const greaterThanMax = meta.hasMax && meta.maxCents !== null && targetAmount > meta.maxCents
    return lessThanMin || greaterThanMax
  }

  const isChannelDisabledForAmount = (channel?: any) => {
    if (!requiresOnlineChannel.value) return false
    const targetAmount = expectedOnlinePayCents.value
    if (targetAmount <= 0) return false

    const meta = channelLimitMeta(channel)
    if (!meta.hasMin && !meta.hasMax) return false

    const lessThanMin = meta.hasMin && meta.minCents !== null && targetAmount < meta.minCents
    const greaterThanMax = meta.hasMax && meta.maxCents !== null && targetAmount > meta.maxCents
    if (!lessThanMin && !greaterThanMax) return false

    // 仅在“超出区间隐藏”未开启时，展示但置灰。
    return !meta.hideAmountOutRange
  }

  const channelAmountLimitHint = (channel?: any) => {
    const meta = channelLimitMeta(channel)
    if (meta.hasMin && meta.hasMax && meta.minCents !== null && meta.maxCents !== null) {
      return t('checkout.channelAmountLimitHint', {
        min: formatPrice(centsToAmount(meta.minCents), previewCurrency.value),
        max: formatPrice(centsToAmount(meta.maxCents), previewCurrency.value),
      })
    }
    if (meta.hasMin && meta.minCents !== null) {
      return t('checkout.channelAmountMinHint', {
        min: formatPrice(centsToAmount(meta.minCents), previewCurrency.value),
      })
    }
    if (meta.hasMax && meta.maxCents !== null) {
      return t('checkout.channelAmountMaxHint', {
        max: formatPrice(centsToAmount(meta.maxCents), previewCurrency.value),
      })
    }
    return ''
  }

  const handleSelectChannel = (channel?: any) => {
    if (!channel || isChannelDisabledForAmount(channel)) return
    manuallySelected.value = true
    selectedChannelId.value = Number(channel.id) || null
  }

  const selectedChannelAmountHint = computed(() => {
    const channel = paymentChannels.value.find((item: any) => Number(item?.id) === Number(selectedChannelId.value))
    if (!channel) return ''
    if (!isChannelDisabledForAmount(channel)) return ''
    return channelAmountLimitHint(channel)
  })

  const formatChannelFeeRate = (channel?: any) => {
    const bp = rateToBasisPoints(channel?.fee_rate)
    if (bp === null) return '0.00%'
    return `${basisPointsToPercent(bp)}%`
  }

  const formatChannelFixedFee = (channel?: any) => {
    const fixed = channel?.fixed_fee
    if (fixed === null || fixed === undefined || fixed === '' || Number(fixed) === 0) {
      return formatPrice('0.00', previewCurrency.value)
    }
    return formatPrice(String(fixed), previewCurrency.value)
  }

  const totalAmount = computed(() => {
    const totalCents = cartItems.value.reduce((sum, item) => {
      const amountCents = amountToCents(item.priceAmount)
      const qty = parseInteger(item.quantity)
      if (amountCents === null || qty === null) return sum
      return sum + amountCents * qty
    }, 0)
    return centsToAmount(totalCents)
  })

  const totalCurrency = computed(() => siteCurrency.value || 'CNY')

  const previewCurrency = computed(() => preview.value?.currency || totalCurrency.value)
  const previewOriginal = computed(() => preview.value?.original_amount ?? totalAmount.value)
  const previewCoupon = computed(() => preview.value?.discount_amount ?? '0')
  const previewPromotion = computed(() => preview.value?.promotion_discount_amount ?? '0')
  const previewWholesale = computed(() => preview.value?.wholesale_discount_amount ?? '0')
  const previewMemberDiscount = computed(() => preview.value?.member_discount_amount ?? '0')
  const previewTotal = computed(() => preview.value?.total_amount ?? totalAmount.value)
  const checkoutItemCurrency = computed(() => previewCurrency.value)

  const previewItemsByKey = computed(() => {
    const map = new Map<string, any>()
    const items = Array.isArray(preview.value?.items) ? preview.value.items : []
    for (const item of items) {
      map.set(`${item.product_id}:${normalizeSkuId(item.sku_id)}`, item)
    }
    return map
  })

  const cartProductQuantities = computed(() => {
    const map = new Map<number, number>()
    for (const item of cartItems.value) {
      const productId = Number(item.productId || 0)
      const qty = parseInteger(item.quantity)
      if (!Number.isFinite(productId) || productId <= 0 || qty === null || qty <= 0) continue
      map.set(productId, (map.get(productId) || 0) + qty)
    }
    return map
  })

  const hasPositiveAmount = (amount: any) => {
    const cents = amountToCents(amount)
    return cents !== null && cents > 0
  }

  const formatDiscountPrice = (amount: any, currency?: any) => {
    return hasPositiveAmount(amount) ? `-${formatPrice(amount, currency)}` : formatPrice(amount, currency)
  }

  const checkoutMode = ref<'guest' | 'member'>('guest')
  const guestEmail = ref(loadCheckoutDraft().guestEmail)
  const guestCaptchaPayload = ref<CaptchaPayload>({})
  const guestTurnstileToken = ref('')
  const guestImageCaptchaRef = ref<InstanceType<typeof ImageCaptcha> | null>(null)
  const guestTurnstileRef = ref<InstanceType<typeof TurnstileCaptcha> | null>(null)

  const manualFieldTypes = new Set(['text', 'textarea', 'phone', 'email', 'number', 'select', 'radio', 'checkbox'])
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const phonePattern = /^\+?[0-9\-()\s]{6,20}$/
  const findLastUnescapedSlash = (value: string) => {
    for (let index = value.length - 1; index > 0; index -= 1) {
      if (value[index] !== '/') {
        continue
      }
      let backslashes = 0
      for (let cursor = index - 1; cursor >= 0 && value[cursor] === '\\'; cursor -= 1) {
        backslashes += 1
      }
      if (backslashes % 2 === 0) {
        return index
      }
    }
    return -1
  }

  const compileManualRegex = (rawRegex?: string) => {
    const text = String(rawRegex || '').trim()
    if (!text) {
      return null
    }

    if (text.startsWith('/')) {
      const lastSlashIndex = findLastUnescapedSlash(text)
      if (lastSlashIndex > 0) {
        const pattern = text.slice(1, lastSlashIndex)
        const flags = text.slice(lastSlashIndex + 1)
        if (/^[gimsuy]*$/.test(flags)) {
          try {
            return new RegExp(pattern, flags)
          } catch {
            return null
          }
        }
      }
    }

    try {
      return new RegExp(text)
    } catch {
      return null
    }
  }

  const manualFormData = ref<Record<string, Record<string, any>>>(loadCheckoutDraft().manualFormData)
  const submitAttempted = ref(false)
  // 已交互（blur 过）的字段：手机号这类格式问题要在用户离开输入框时
  // 就地提示，而不是等到点提交后才在右侧汇总区冒出一句笼统的错误。
  const touchedManualFields = ref<Record<string, boolean>>({})

  const normalizeManualFormSchema = (rawSchema: any): ManualFormField[] => {
    const rawFields = Array.isArray(rawSchema?.fields) ? rawSchema.fields : []
    return rawFields
      .map((rawField: any) => {
        const key = String(rawField?.key || '').trim()
        const type = String(rawField?.type || '').trim()
        if (!key || !manualFieldTypes.has(type)) {
          return null
        }
        const options = Array.isArray(rawField?.options)
          ? rawField.options.map((item: any) => String(item || '').trim()).filter(Boolean)
          : []
        const minValue = Number(rawField?.min)
        const maxValue = Number(rawField?.max)
        const maxLenValue = Number(rawField?.max_len)
        return {
          key,
          type,
          required: Boolean(rawField?.required),
          label: rawField?.label || undefined,
          placeholder: rawField?.placeholder || undefined,
          regex: String(rawField?.regex || '').trim() || undefined,
          min: Number.isFinite(minValue) ? minValue : undefined,
          max: Number.isFinite(maxValue) ? maxValue : undefined,
          max_len: Number.isFinite(maxLenValue) ? maxLenValue : undefined,
          options: Array.from(new Set(options)),
        } as ManualFormField
      })
      .filter(Boolean) as ManualFormField[]
  }

  const manualFormProducts = computed<ManualFormProduct[]>(() => {
    const grouped = new Map<number, ManualFormProduct>()
    cartItems.value.forEach((item) => {
      // 按 schema 而非交付类型判断：对接商品对外展示为 auto 时也可能需要交付资料
      const fields = normalizeManualFormSchema(item.manualFormSchema)
      if (fields.length === 0) {
        return
      }
      const productId = Number(item.productId)
      if (!Number.isFinite(productId) || productId <= 0) {
        return
      }
      const normalizedProductId = Math.trunc(productId)
      const existing = grouped.get(normalizedProductId)
      if (existing) {
        existing.skuCount += 1
        return
      }
      grouped.set(normalizedProductId, {
        itemKey: String(normalizedProductId),
        productId: normalizedProductId,
        title: item.title,
        fields,
        skuCount: 1,
      })
    })
    return Array.from(grouped.values())
  })

  watch(manualFormProducts, (products) => {
    const nextData: Record<string, Record<string, any>> = {}
    products.forEach((product) => {
      const key = product.itemKey
      const current = manualFormData.value[key] || {}
      const formValues: Record<string, any> = {}
      product.fields.forEach((field) => {
        const currentValue = current[field.key]
        if (field.type === 'checkbox') {
          formValues[field.key] = Array.isArray(currentValue)
            ? currentValue.map((item: any) => String(item)).filter(Boolean)
            : []
        } else {
          formValues[field.key] = currentValue == null ? '' : String(currentValue)
        }
      })
      nextData[key] = formValues
    })
    manualFormData.value = nextData
  }, { immediate: true, deep: true })

  // 商品表单的 label / placeholder 可能是后台手填的纯字符串，也可能是多语言对象；
  // 两种形态都要能显示对应语言文案，不能因为纯字符串而回退成字段 key。
  // 回退成 key 会让「卡片类型（实体卡 / eSIM）」整段消失，只剩 "card_type *"，
  // 看起来就像字段被隐藏却仍然必填。
  const resolveLocalizedText = (jsonData?: Record<string, string> | string, fallback = '') => {
    if (!jsonData) return fallback
    if (typeof jsonData === 'string') {
      const text = jsonData.trim()
      return text || fallback
    }
    const locale = appStore.locale
    const pick = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
    const candidates = [
      pick(jsonData[locale]),
      locale === 'zh-CN' ? '' : pick(jsonData['zh-CN']),
      locale === 'zh-TW' ? '' : pick(jsonData['zh-TW']),
      pick(jsonData['en-US']),
    ]
    for (const candidate of candidates) {
      if (candidate) return candidate
    }
    // 退化顺序：任意语言 -> 原始 key
    const anyValue = Object.values(jsonData).find((value) => typeof value === 'string' && value.trim())
    return (typeof anyValue === 'string' ? anyValue.trim() : '') || fallback
  }

  const getManualFieldLabel = (field: ManualFormField) => {
    return resolveLocalizedText(field.label, field.key)
  }

  const getManualFieldPlaceholder = (field: ManualFormField) => {
    return resolveLocalizedText(field.placeholder, '')
  }

  const manualFieldErrorKey = (itemKey: string, fieldKey: string) => `${itemKey}:${fieldKey}`

  const manualFormValidation = computed(() => {
    const errors: Record<string, string> = {}
    let firstError = ''

    const setError = (itemKey: string, field: ManualFormField, message: string) => {
      const errorKey = manualFieldErrorKey(itemKey, field.key)
      if (!errors[errorKey]) {
        errors[errorKey] = message
        if (!firstError) {
          firstError = message
        }
      }
    }

    manualFormProducts.value.forEach((product) => {
      const values = manualFormData.value[product.itemKey] || {}
      product.fields.forEach((field) => {
        const fieldLabel = getManualFieldLabel(field)
        const rawValue = values[field.key]
        // eSIM 不需要收货地址：选了电子卡时收货地址字段不再必填；实体卡仍必须填地址。
        // 其他必填字段（如卡类型、邮箱）不受影响。
        const fieldRequired = isManualFieldRequired(field, values)
        if (field.type === 'checkbox') {
          const list = Array.isArray(rawValue)
            ? rawValue.map((item: any) => String(item).trim()).filter(Boolean)
            : []
          if (fieldRequired && list.length === 0) {
            setError(product.itemKey, field, t('checkout.manualFormFieldRequired', { name: fieldLabel }))
            return
          }
          if (list.length > 0 && field.options.length > 0 && list.some((item) => !field.options.includes(item))) {
            setError(product.itemKey, field, t('checkout.manualFormFieldOptionInvalid', { name: fieldLabel }))
          }
          return
        }

        const text = rawValue == null ? '' : String(rawValue).trim()
        if (fieldRequired && !text) {
          setError(product.itemKey, field, t('checkout.manualFormFieldRequired', { name: fieldLabel }))
          return
        }
        if (!text) {
          return
        }

        if ((field.type === 'text' || field.type === 'textarea' || field.type === 'phone' || field.type === 'email') && field.max_len && text.length > field.max_len) {
          setError(product.itemKey, field, t('checkout.manualFormFieldMaxLength', { name: fieldLabel, max: field.max_len }))
          return
        }
        if (field.type === 'phone' && !phonePattern.test(text)) {
          // 手机号单独给一条可执行的提示：原先只说「格式不正确」，
          // 用户不知道该填成什么样（要不要区号、能不能带 + 号）。
          setError(product.itemKey, field, t('checkout.manualFormFieldPhoneInvalid', { name: fieldLabel }))
          return
        }
        if (field.type === 'email' && !emailPattern.test(text)) {
          setError(product.itemKey, field, t('checkout.manualFormFieldInvalid', { name: fieldLabel }))
          return
        }
        if (field.type === 'number') {
          const numberValue = Number(text)
          if (!Number.isFinite(numberValue)) {
            setError(product.itemKey, field, t('checkout.manualFormFieldNumberInvalid', { name: fieldLabel }))
            return
          }
          if ((field.min !== undefined && numberValue < field.min) || (field.max !== undefined && numberValue > field.max)) {
            setError(product.itemKey, field, t('checkout.manualFormFieldNumberRange', { name: fieldLabel }))
            return
          }
        }
        if ((field.type === 'select' || field.type === 'radio') && field.options.length > 0 && !field.options.includes(text)) {
          setError(product.itemKey, field, t('checkout.manualFormFieldOptionInvalid', { name: fieldLabel }))
          return
        }
        if (field.regex) {
          const regex = compileManualRegex(field.regex)
          if (!regex || !regex.test(text)) {
            setError(product.itemKey, field, t('checkout.manualFormFieldInvalid', { name: fieldLabel }))
          }
        }
      })
    })

    return {
      valid: Object.keys(errors).length === 0,
      errors,
      firstError,
    }
  })

  const manualFieldError = (itemKey: string, fieldKey: string) => {
    return manualFormValidation.value.errors[manualFieldErrorKey(itemKey, fieldKey)] || ''
  }

  // 标记某字段已交互。字段被碰过（或已尝试提交）后，才在输入框下方
  // 显示该字段的错误；未交互的字段保持安静，避免一进页面满屏红字。
  const markManualFieldTouched = (itemKey: string, fieldKey: string) => {
    const errorKey = manualFieldErrorKey(itemKey, fieldKey)
    if (touchedManualFields.value[errorKey]) return
    touchedManualFields.value = { ...touchedManualFields.value, [errorKey]: true }
  }

  const isManualFieldTouched = (itemKey: string, fieldKey: string) => {
    if (submitAttempted.value) return true
    return !!touchedManualFields.value[manualFieldErrorKey(itemKey, fieldKey)]
  }

  const buildManualFormDataPayload = () => {
    const payload: Record<string, any> = {}
    manualFormProducts.value.forEach((product) => {
      const values = manualFormData.value[product.itemKey] || {}
      const row: Record<string, any> = {}
      product.fields.forEach((field) => {
        const rawValue = values[field.key]
        if (field.type === 'checkbox') {
          const list = Array.isArray(rawValue)
            ? rawValue.map((item: any) => String(item).trim()).filter(Boolean)
            : []
          if (list.length > 0) {
            row[field.key] = list
          }
          return
        }
        const text = rawValue == null ? '' : String(rawValue).trim()
        if (text) {
          row[field.key] = text
        }
      })
      payload[product.itemKey] = row
    })
    return payload
  }

  const manualFormFingerprint = computed(() => JSON.stringify(manualFormData.value))

  // 游客下单后要把「订单号 + 手机号后四位」带去支付页，这样支付页能直接
  // 展示金额、二维码与收款地址，不必让用户再填一次。
  //
  // 后端 orderMatchesPhoneSuffix 校验的正是订单项人工交付表单里的手机号末四位，
  // 这里从同一份表单数据推导，与后端校验口径一致；校验仍由后端完成，
  // 前端只是把用户刚填过的值带过去，并不绕过任何鉴权。
  //
  // 必须在 clearSourceStore() 之前调用：清空购物车 / 立即购买后，
  // manualFormProducts 会变成空列表，再推导就会得到空后四位。
  const deriveGuestPhoneLast4 = (): string => deriveGuestPhoneLast4FromForm(manualFormData.value)


  const isGuestCheckout = computed(() => !userAuthStore.isAuthenticated && checkoutMode.value === 'guest')
  const guestEmailValid = computed(() => {
    if (!isGuestCheckout.value) return true
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.value.trim())
  })

  const captchaConfig = computed(() => appStore.config?.captcha || null)
  const captchaProvider = computed(() => String(captchaConfig.value?.provider || 'none'))
  const guestCaptchaEnabled = computed(() => {
    if (!isGuestCheckout.value) return false
    return !!captchaConfig.value?.scenes?.guest_create_order && captchaProvider.value !== 'none'
  })
  const guestTurnstileSiteKey = computed(() => String(captchaConfig.value?.turnstile?.site_key || ''))

  const getGuestCaptchaPayload = (): CaptchaPayload | undefined => {
    if (!guestCaptchaEnabled.value) return undefined
    if (captchaProvider.value === 'image') {
      return {
        captcha_id: guestCaptchaPayload.value.captcha_id || '',
        captcha_code: guestCaptchaPayload.value.captcha_code || '',
      }
    }
    if (captchaProvider.value === 'turnstile') {
      return {
        turnstile_token: guestTurnstileToken.value,
      }
    }
    return undefined
  }

  const handleGuestCaptchaConfigStale = async () => {
    await appStore.loadConfig(true)
    guestCaptchaPayload.value = {}
    guestTurnstileToken.value = ''
  }

  const canSubmit = computed(() => {
    if (syncingStock.value) return false
    if (submitting.value) return false
    if (cartItems.value.length === 0) return false
    if (!manualFormValidation.value.valid) return false
    if (cartItems.value.some((item) => itemStockExceeded(item))) return false
    if (cartItems.value.some((item) => itemMinNotMet(item))) return false
    if (walletOnlyPayment.value && expectedOnlinePayCents.value > 0) return false
    if (!walletOnlyPayment.value && requiresOnlineChannel.value && !selectedChannelId.value) return false
    if (requiresOnlineChannel.value && selectedChannelAmountHint.value) return false
    if (userAuthStore.isAuthenticated) return true
    if (checkoutMode.value !== 'guest') return false
    if (!guestEmail.value.trim() || !guestEmailValid.value) return false
    if (!guestCaptchaEnabled.value) return true
    if (captchaProvider.value === 'image') {
      return Boolean(guestCaptchaPayload.value.captcha_id && guestCaptchaPayload.value.captcha_code)
    }
    if (captchaProvider.value === 'turnstile') {
      return Boolean(guestTurnstileToken.value)
    }
    return false
  })

  const submitBlockedReason = computed(() => {
    if (syncingStock.value) return t('checkout.stockSyncing')
    if (cartItems.value.length === 0) return t('checkout.errors.emptyCart')
    if (!manualFormValidation.value.valid) {
      return manualFormValidation.value.firstError || t('checkout.errors.manualFormInvalid')
    }
    const stockBlockedItem = cartItems.value.find((item) => itemStockExceeded(item))
    if (stockBlockedItem) {
      return itemStockHint(stockBlockedItem) || t('cart.stockOut')
    }
    const minBlockedItem = cartItems.value.find((item) => itemMinNotMet(item))
    if (minBlockedItem) {
      return t('cart.minPurchaseNotMet', { count: itemPurchaseMin(minBlockedItem) })
    }
    if (walletOnlyPayment.value && expectedOnlinePayCents.value > 0) return t('payment.walletInsufficientHint')
    if (!walletOnlyPayment.value && requiresOnlineChannel.value && !selectedChannelId.value) return t('checkout.errors.selectPayment')
    if (requiresOnlineChannel.value && selectedChannelAmountHint.value) return selectedChannelAmountHint.value
    if (userAuthStore.isAuthenticated) return ''
    if (checkoutMode.value !== 'guest') return t('checkout.errors.loginOrGuest')
    if (!guestEmail.value.trim()) return t('checkout.errors.missingGuest')
    if (!guestEmailValid.value) return t('error.email_invalid')
    if (guestCaptchaEnabled.value) {
      if (captchaProvider.value === 'image' && (!guestCaptchaPayload.value.captcha_id || !guestCaptchaPayload.value.captcha_code)) {
        return t('auth.common.captchaRequired')
      }
      if (captchaProvider.value === 'turnstile' && !guestTurnstileToken.value) {
        return t('auth.common.captchaRequired')
      }
    }
    return ''
  })

  const previewStatusText = computed(() => couponRefreshing.value
    ? t('checkout.couponRefreshing')
    : t('checkout.previewLoading'))

  /**
   * 优惠券相关的错误提示单独抽出，用于在优惠券输入框下方就近展示。
   *
   * 后端对优惠券的失败（不存在 / 已过期 / 不适用等）统一走 preview 接口，
   * 错误文案混在 previewError 里；右侧汇总区只有一个笼统的 alert，
   * 移动端左右两栏纵向堆叠，用户根本看不出提示说的是刚输入的优惠码。
   */
  const COUPON_ERROR_KEY_PATTERN = /error\.coupon_[a-z_]+/i
  const COUPON_ERROR_TEXT_PATTERN = /(优惠券|優惠券|coupon)/i
  const COUPON_ERROR_REASON_PATTERN = /(不合法|不存在|未启用|未开始|已过期|已用完|使用上限|使用门槛|不适用|不可使用|限游客|限会员|invalid|not found|expired|inactive|not started|usage limit|per user|minimum|not applicable|not allowed)/i

  const couponError = computed(() => {
    const raw = String(previewError.value || error.value || '').trim()
    if (!raw) return ''
    if (COUPON_ERROR_KEY_PATTERN.test(raw)) return raw
    if (COUPON_ERROR_TEXT_PATTERN.test(raw) && COUPON_ERROR_REASON_PATTERN.test(raw)) return raw
    return ''
  })

  const checkoutAlert = computed<PageAlert | null>(() => {
    if (error.value) {
      return { level: 'error' as const, message: error.value }
    }
    if (previewError.value) {
      return { level: 'error' as const, message: previewError.value }
    }
    if (!canSubmit.value && submitBlockedReason.value) {
      return { level: 'warning' as const, message: submitBlockedReason.value }
    }
    return null
  })

  const buildItemsPayload = () => cartItems.value.map(item => ({
    product_id: item.productId,
    sku_id: normalizeSkuId(item.skuId) || undefined,
    quantity: item.quantity,
    fulfillment_type: item.fulfillmentType || undefined,
  }))

  const buildOrderPayload = () => ({
    coupon_code: normalizedCouponCode.value || undefined,
    affiliate_code: getAffiliateCode() || undefined,
    affiliate_visitor_key: getAffiliateVisitorKey() || undefined,
    items: buildItemsPayload(),
    manual_form_data: buildManualFormDataPayload(),
  })

  const loadOrderPaymentChannels = async () => {
    if (!userAuthStore.isAuthenticated) {
      orderPaymentChannels.value = []
      orderPaymentChannelsLoaded.value = true
      return
    }
    if (!requiresOnlineChannel.value) {
      orderPaymentChannels.value = []
      orderPaymentChannelsLoaded.value = true
      return
    }
    if (cartItems.value.length === 0 || !preview.value) {
      orderPaymentChannels.value = []
      orderPaymentChannelsLoaded.value = false
      return
    }
    const requestId = ++orderPaymentChannelsRequestId.value
    try {
      const response = await userOrderAPI.getPaymentChannels({
        amount: centsToAmount(expectedOnlinePayCents.value),
        items: buildItemsPayload(),
      })
      if (requestId !== orderPaymentChannelsRequestId.value) return
      const channels = response.data.data
      orderPaymentChannels.value = Array.isArray(channels) ? channels : []
      orderPaymentChannelsLoaded.value = true
    } catch {
      if (requestId !== orderPaymentChannelsRequestId.value) return
      const fallback = preview.value?.payment_channels
      orderPaymentChannels.value = Array.isArray(fallback) ? fallback : []
      orderPaymentChannelsLoaded.value = true
    }
  }

  const debouncedLoadOrderPaymentChannels = debounceAsync(loadOrderPaymentChannels, 250)

  const syncCartStockSnapshots = async () => {
    if (isBuyNowMode.value) return
    if (syncingStock.value) return
    syncingStock.value = true
    try {
      await refreshCartStockSnapshots(cartStore)
    } finally {
      syncingStock.value = false
    }
  }

  const loadPreview = async () => {
    if (syncingStock.value) {
      preview.value = null
      orderPaymentChannels.value = []
      previewError.value = ''
      couponRefreshing.value = false
      return
    }
    if (cartItems.value.length === 0) {
      preview.value = null
      orderPaymentChannels.value = []
      previewError.value = ''
      couponRefreshing.value = false
      return
    }
    if (isGuestCheckout.value && (!guestEmail.value.trim() || !guestEmailValid.value)) {
      preview.value = null
      orderPaymentChannels.value = []
      previewError.value = ''
      couponRefreshing.value = false
      return
    }

    if (cartItems.value.some((item) => itemStockExceeded(item))) {
      preview.value = null
      orderPaymentChannels.value = []
      previewError.value = ''
      couponRefreshing.value = false
      return
    }
    if (cartItems.value.some((item) => itemMinNotMet(item))) {
      preview.value = null
      orderPaymentChannels.value = []
      previewError.value = ''
      couponRefreshing.value = false
      return
    }

    const requestId = ++previewRequestId.value
    previewLoading.value = true
    previewError.value = ''

    try {
      const payload: any = buildOrderPayload()

      let response
      if (userAuthStore.isAuthenticated) {
        response = await userOrderAPI.preview(payload)
      } else {
        response = await guestOrderAPI.preview({
          ...payload,
          email: guestEmail.value.trim(),
        })
      }

      if (requestId !== previewRequestId.value) return
      preview.value = response.data.data
      if (userAuthStore.isAuthenticated) {
        debouncedLoadOrderPaymentChannels()
      } else {
        orderPaymentChannels.value = []
      }
    } catch (err: any) {
      if (requestId !== previewRequestId.value) return
      preview.value = null
      orderPaymentChannels.value = []
      previewError.value = err.message || t('checkout.previewFailed')
    } finally {
      if (requestId === previewRequestId.value) {
        previewLoading.value = false
        couponRefreshing.value = false
      }
    }
  }

  const debouncedLoadPreview = debounceAsync(loadPreview, 300)

  const loadPreviewNow = async () => {
    debouncedLoadPreview.cancel()
    debouncedLoadOrderPaymentChannels.cancel()
    await loadPreview()
  }

  const clearSourceStore = () => {
    if (isBuyNowMode.value) {
      buyNowStore.clear()
    } else {
      cartStore.clear()
    }
    clearCheckoutDraft()
  }

  const handleSubmit = async () => {
    submitAttempted.value = true
    error.value = ''
    previewError.value = ''
    if (!canSubmit.value) {
      error.value = submitBlockedReason.value || t('checkout.errors.submitFailed')
      return
    }

    submitting.value = true
    try {
      await loadPreviewNow()
      if (previewError.value) {
        error.value = previewError.value
        return
      }

      const payload = {
        ...buildOrderPayload(),
        channel_id: requiresOnlineChannel.value ? (selectedChannelId.value || undefined) : undefined,
        use_balance: useBalance.value,
      }

      let responseData: any

      if (userAuthStore.isAuthenticated) {
        const response = await userOrderAPI.createAndPay(payload)
        responseData = response.data.data
      } else {
        const response = await guestOrderAPI.createAndPay({
          ...payload,
          email: guestEmail.value.trim(),
          captcha_payload: getGuestCaptchaPayload(),
        })
        responseData = response.data.data
      }

      // 后端「先建单后支付」：支付失败时订单已创建，失败原因在 payment_error 字段。
      // 成功分支不带该字段，所以「存在且非空」即判定失败 —— 不能靠 order_no 推断，
      // 失败分支同样带 order_no，两者形状完全一致。
      const outcome = resolveCreateAndPayOutcome(responseData)
      if (outcome.kind === 'failed') {
        error.value = t(outcome.i18nKey)
        return
      }

      // 先取出后四位，再清空购物车 / 立即购买。清空后表单商品列表会变空，
      // 支付页就会因为 last4 为空而退回「订单号 + 后四位」输入框。
      const guestPhoneLast4 = userAuthStore.isAuthenticated ? '' : deriveGuestPhoneLast4()

      clearSourceStore()

      // 游客：把订单号与手机号后四位一起带到支付页，支付页直接展示付款信息，
      // 不再要求用户重新输入订单号和手机号后四位。
      if (!userAuthStore.isAuthenticated) {
        saveGuestOrderAuth({
          email: guestEmail.value.trim(),
          orderNo: outcome.orderNo,
          last4: guestPhoneLast4,
        })
      }

      // Redirect to the existing Payment page which handles all payment display
      const query = userAuthStore.isAuthenticated
        ? `order_no=${encodeURIComponent(outcome.orderNo)}`
        : `guest=1&order_no=${encodeURIComponent(outcome.orderNo)}`
      router.push(withStoreLocaleQuery(`/pay?${query}`, appStore.locale))
    } catch (err: any) {
      error.value = err.message || t('checkout.errors.submitFailed')
      if (guestCaptchaEnabled.value && captchaProvider.value === 'image') {
        guestImageCaptchaRef.value?.refresh()
      }
      if (guestCaptchaEnabled.value && captchaProvider.value === 'turnstile') {
        guestTurnstileRef.value?.reset()
        guestTurnstileToken.value = ''
      }
    } finally {
      submitting.value = false
    }
  }

  watch(
    () => [cartItems.value, manualFormFingerprint.value, normalizedCouponCode.value, checkoutMode.value, guestEmail.value, userAuthStore.isAuthenticated],
    () => {
      debouncedLoadPreview()
    },
    { deep: true }
  )

  // 结算草稿落盘：切语言/刷新后恢复用户已填内容。
  watch(
    () => [guestEmail.value, manualFormFingerprint.value],
    () => {
      saveCheckoutDraft({
        guestEmail: guestEmail.value,
        manualFormData: manualFormData.value,
      })
    },
    { deep: true }
  )

  watch(walletOnlyPayment, (v) => {
    if (v) useBalance.value = true
  }, { immediate: true })

  watch(normalizedCouponCode, (value, previous) => {
    if (value === previous) return
    couponRefreshing.value = true
    error.value = ''
    previewError.value = ''
  })

  watch(
    () => [userAuthStore.isAuthenticated, requiresOnlineChannel.value, expectedOnlinePayCents.value, preview.value?.total_amount],
    () => {
      debouncedLoadOrderPaymentChannels()
    }
  )

  watch(
    () => [
      paymentChannels.value, expectedOnlinePayCents.value, requiresOnlineChannel.value,
      walletOnlyPayment.value, appStore.config?.default_payment_channel_id,
    ],
    () => {
      selectedChannelId.value = resolveCheckoutChannel({
        channels: paymentChannels.value,
        current: selectedChannelId.value,
        manual: manuallySelected.value,
        defaultId: appStore.config?.default_payment_channel_id,
        online: requiresOnlineChannel.value && !walletOnlyPayment.value && expectedOnlinePayCents.value > 0,
        disabled: isChannelDisabledForAmount,
      })
    },
    { deep: true, immediate: true }
  )

  const loadWalletBalance = async () => {
    if (!userAuthStore.isAuthenticated) return
    walletLoading.value = true
    try {
      const response = await walletAPI.account()
      walletBalance.value = String(response.data.data?.balance || '0')
      canPayWithBalance.value = response.data.data?.can_pay_with_balance === true
    } catch {
      walletBalance.value = '0'
      canPayWithBalance.value = false
    } finally {
      walletLoading.value = false
    }
  }

  onMounted(async () => {
    if (!appStore.config) {
      await appStore.loadConfig()
    }
    await syncCartStockSnapshots()
    debouncedLoadPreview()
    loadWalletBalance()
  })

  onUnmounted(() => {
    debouncedLoadPreview.cancel()
    debouncedLoadOrderPaymentChannels.cancel()
  })

  const cartItemKey = (item: CartItem) => `${item.productId}:${normalizeSkuId(item.skuId)}`

  const itemSkuDisplay = (item: CartItem) => buildSkuDisplayText({
    skuCode: item.skuCode,
    specValues: item.skuSpecValues,
    fallback: t('productDetail.skuFallback'),
    locale: appStore.locale,
  })

  const checkoutItemImage = (item: CartItem) => {
    const rawImage = String(item.image || '').trim()
    if (!rawImage) return ''
    return getImageUrl(rawImage)
  }

  const cartItemSubtotalCents = (item: CartItem) => {
    const amountCents = amountToCents(item.priceAmount)
    const qty = parseInteger(item.quantity)
    if (amountCents === null || qty === null) {
      return null
    }
    return amountCents * qty
  }

  const cartItemWholesaleSubtotalCents = (item: CartItem) => {
    const qty = parseInteger(item.quantity)
    if (qty === null || qty <= 0 || !Array.isArray(item.wholesalePrices)) {
      return null
    }
    const productId = Number(item.productId || 0)
    const matchQuantity = cartProductQuantities.value.get(productId) || qty
    const matchedPriceCents = amountToCents(resolveWholesalePriceAmount(
      item,
      item.priceAmount,
      matchQuantity,
      item.skuId,
      item.skuCode,
      qty,
    ))
    if (matchedPriceCents === null) return null
    return matchedPriceCents * qty
  }

  const checkoutItemPreview = (item: CartItem) => previewItemsByKey.value.get(cartItemKey(item))

  const checkoutItemOriginalCents = (item: CartItem) => {
    const previewItem = checkoutItemPreview(item)
    const previewOriginalCents = amountToCents(previewItem?.original_total_price)
    if (previewOriginalCents !== null) return previewOriginalCents
    return cartItemSubtotalCents(item)
  }

  const checkoutItemPayableCents = (item: CartItem) => {
    const previewItem = checkoutItemPreview(item)
    const previewPayableCents = amountToCents(previewItem?.total_price)
    if (previewPayableCents !== null) {
      const couponDiscountCents = amountToCents(previewItem?.coupon_discount_amount) || 0
      return Math.max(0, previewPayableCents - couponDiscountCents)
    }
    const wholesaleSubtotal = cartItemWholesaleSubtotalCents(item)
    if (wholesaleSubtotal !== null) return wholesaleSubtotal
    return checkoutItemOriginalCents(item)
  }

  const pricePartsFromCents = (cents: number | null) => {
    if (cents === null) return { integer: '-', decimal: '' }
    const amount = centsToAmount(Math.max(0, cents))
    const [integer, decimal = ''] = amount.split('.')
    return {
      integer,
      decimal: decimal ? `.${decimal}` : '',
    }
  }

  const checkoutItemPriceParts = (item: CartItem) => pricePartsFromCents(checkoutItemPayableCents(item))

  const checkoutItemOriginalPriceParts = (item: CartItem) => pricePartsFromCents(checkoutItemOriginalCents(item))

  const checkoutItemHasPriceDiscount = (item: CartItem) => {
    const originalCents = checkoutItemOriginalCents(item)
    const payableCents = checkoutItemPayableCents(item)
    return originalCents !== null && payableCents !== null && originalCents > payableCents
  }

  const normalizeManualStockTotal = (value: unknown) => {
    const numberValue = Number(value)
    if (!Number.isFinite(numberValue)) return 0
    const integerValue = Math.floor(numberValue)
    if (integerValue === -1) return -1
    return Math.max(integerValue, 0)
  }

  const hasItemStockSnapshot = (item: CartItem) => Boolean(String(item.skuStockSnapshotAt || '').trim())

  const shouldEnforceItemStock = (item: CartItem) => {
    if (item.skuStockQuantityHidden === true) return false
    if (item.fulfillmentType === 'auto') return true
    if (item.fulfillmentType === 'upstream') return true
    if (item.fulfillmentType !== 'manual') return false
    if (!hasItemStockSnapshot(item)) return false
    const total = normalizeManualStockTotal(item.skuManualStockTotal)
    if (total === -1) return false
    if (item.skuStockEnforced === true) return true
    if (item.skuStockEnforced === false) return false
    return true
  }

  // itemExactAvailableStock 返回公开接口下发的真实可售数。
  // -1 表示不限量（返回 null）；字段缺失返回 null（表示未知，不做钳制）。
  const itemExactAvailableStock = (item: CartItem) => {
    const exact = item.skuManualStockAvailableExact
    if (exact === undefined || exact === null) return null
    const numberValue = Number(exact)
    if (!Number.isFinite(numberValue)) return null
    const integerValue = Math.floor(numberValue)
    if (integerValue === -1) return null
    return Math.max(integerValue, 0)
  }

  // itemPurchaseLimitStock 读取服务端下发的真实可售上限。
  // 该字段不受库存展示模式掩码影响，展示数量被隐藏时只能靠它钳制数量。
  const itemPurchaseLimitStock = (item: CartItem) => {
    const limit = item.skuPurchaseLimit
    if (limit === undefined || limit === null) return null
    const numberValue = Number(limit)
    if (!Number.isFinite(numberValue)) return null
    const integerValue = Math.floor(numberValue)
    if (integerValue === -1) return null
    return Math.max(integerValue, 0)
  }

  const itemAvailableStock = (item: CartItem) => {
    // purchase_limit 优先：它就是真实可售数量，展示模式不会对它做掩码。
    const purchaseLimitStock = itemPurchaseLimitStock(item)
    if (purchaseLimitStock !== null) return purchaseLimitStock
    if (item.skuStockQuantityHidden === true) {
      return item.skuStockStatus === 'out_of_stock' ? 0 : null
    }
    if (!shouldEnforceItemStock(item)) return null
    if (item.fulfillmentType === 'upstream') {
      const upstreamStock = Number(item.skuUpstreamStock ?? 0)
      if (upstreamStock === -1) return null // 无限库存
      return Math.max(upstreamStock, 0)
    }
    if (item.fulfillmentType === 'auto') {
      return resolveAutoStockLimit(item.skuAutoStockAvailable)
    }
    const total = normalizeManualStockTotal(item.skuManualStockTotal)
    if (total === -1) return null
    return total
  }

  const itemMaxQuantity = (item: CartItem) => {
    const available = itemAvailableStock(item)
    const purchaseLimit = itemPurchaseLimit(item)
    // 真实可售数优先：公开接口给出精确剩余量时，购物车/预览/下单都以它为上限。
    const exact = itemExactAvailableStock(item)
    const effective = exact !== null ? exact : available
    if (effective === null && purchaseLimit === null) return Number.MAX_SAFE_INTEGER
    if (effective === null) return purchaseLimit || 0
    if (purchaseLimit === null) return Math.max(effective, 0)
    return Math.max(Math.min(effective, purchaseLimit), 0)
  }

  const itemStockExceeded = (item: CartItem) => {
    const qty = parseInteger(item.quantity)
    if (qty === null) return true
    return qty > itemMaxQuantity(item)
  }

  const itemMinNotMet = (item: CartItem) => {
    const qty = parseInteger(item.quantity)
    if (qty === null) return false
    return qty < itemPurchaseMin(item)
  }

  const itemStockHint = (item: CartItem) => {
    const available = itemAvailableStock(item)
    const purchaseLimit = itemPurchaseLimit(item)
    const maxQuantity = itemMaxQuantity(item)
    if (itemMinNotMet(item)) {
      return t('cart.minPurchaseNotMet', { count: itemPurchaseMin(item) })
    }
    if (available === null && purchaseLimit === null) return ''
    if (maxQuantity <= 0) return t('cart.stockOut')
    if (itemStockExceeded(item)) {
      if (purchaseLimit !== null && maxQuantity === purchaseLimit && (available === null || purchaseLimit < available)) {
        return t('cart.maxPurchaseExceeded', { count: purchaseLimit })
      }
      return t('cart.stockExceeded', { count: maxQuantity })
    }
    if (available === null) return ''
    if (available <= 0) return t('cart.stockOut')
    return t('cart.stockRemaining', { count: available })
  }

  return {
    // stores / helpers
    userAuthStore,
    getLocalizedText,
    formatPrice,
    getImageUrl,
    // mode / items
    isBuyNowMode,
    cartItems,
    totalItems,
    cartItemKey,
    checkoutItemImage,
    itemSkuDisplay,
    itemStockExceeded,
    itemStockHint,
    checkoutItemCurrency,
    checkoutItemPriceParts,
    checkoutItemOriginalPriceParts,
    checkoutItemHasPriceDiscount,
    // manual form
    manualFormProducts,
    manualFormData,
    submitAttempted,
    getManualFieldLabel,
    getManualFieldPlaceholder,
    manualFieldError,
    markManualFieldTouched,
    isManualFieldTouched,
    // coupon
    configReady,
    couponCode,
    isResellerTenant,
    // mode select / guest
    checkoutMode,
    guestEmail,
    guestEmailValid,
    guestCaptchaEnabled,
    captchaProvider,
    guestCaptchaPayload,
    guestTurnstileToken,
    guestTurnstileSiteKey,
    guestImageCaptchaRef,
    guestTurnstileRef,
    handleGuestCaptchaConfigStale,
    // preview amounts
    previewCurrency,
    previewOriginal,
    previewCoupon,
    previewPromotion,
    previewWholesale,
    previewMemberDiscount,
    previewTotal,
    previewLoading,
    couponRefreshing,
    previewStatusText,
    hasPositiveAmount,
    formatDiscountPrice,
    checkoutAlert,
    couponError,
    // wallet / balance
    showBalanceOption,
    walletLoading,
    walletBalance,
    canPayWithBalance,
    useBalance,
    walletOnlyPayment,
    expectedWalletPaidDisplay,
    expectedOnlinePayDisplay,
    expectedOnlinePayCents,
    // payment channels
    requiresOnlineChannel,
    paymentChannels,
    selectedChannelId,
    isChannelDisabledForAmount,
    channelAmountLimitHint,
    handleSelectChannel,
    formatChannelFeeRate,
    formatChannelFixedFee,
    // submit
    submitting,
    canSubmit,
    handleSubmit,
  }
}
