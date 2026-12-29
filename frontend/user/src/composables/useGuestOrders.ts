import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { guestOrderAPI } from '../api'
import { orderStatusVariant, orderStatusLabel } from '../utils/status'
import { amountToCents } from '../utils/money'
import { clearGuestOrderAuth, loadGuestOrderAuth, saveGuestOrderAuth } from '../utils/guestOrderAuth'
import { formatSiteDateTime } from '../utils/siteDateTime'
import { useAppStore } from '../stores/app'

/**
 * 游客订单查询/列表逻辑（classic + vault 共用）。
 */
export function useGuestOrders() {
  const { t } = useI18n()
  const appStore = useAppStore()

  // 查单凭据统一为「订单号 + 手机号后四位」。
  const savedAuth = ref<{ email: string; order_password?: string; orderNo?: string; last4?: string }>({
    email: '',
    order_password: '',
    orderNo: '',
    last4: '',
  })
  const email = ref('')
  const last4 = ref('')
  const orderNo = ref('')
  const loading = ref(false)
  const error = ref('')
  const orders = ref<any[]>([])
  // 是否已经真正执行过一次查询。
  // 没有查询过时页面不该显示「未找到匹配订单」——那是查询失败才有的结论。
  const hasSearched = ref(false)

  const loadSavedAuth = () => {
    savedAuth.value = loadGuestOrderAuth()
    email.value = savedAuth.value.email
    orderNo.value = savedAuth.value.orderNo || ''
    last4.value = savedAuth.value.last4 || ''
  }

  const hasSavedAuth = computed(() => Boolean(savedAuth.value.orderNo))

  const persistAuth = () => {
    const payload = {
      email: '',
      order_password: '',
      orderNo: orderNo.value.trim(),
      last4: last4.value.trim(),
    }
    saveGuestOrderAuth(payload)
    savedAuth.value = payload
  }

  const clearSaved = () => {
    clearGuestOrderAuth()
    savedAuth.value = { email: '', order_password: '', orderNo: '', last4: '' }
    email.value = ''
    last4.value = ''
    orderNo.value = ''
    orders.value = []
    error.value = ''
    hasSearched.value = false
  }

  const handleSearch = async () => {
    error.value = ''
    if (!orderNo.value.trim()) {
      error.value = t('guestOrders.errors.missingOrderNo')
      return
    }
    if (!last4.value.trim()) {
      error.value = t('guestOrders.errors.missingLast4')
      return
    }
    persistAuth()
    await loadOrder()
  }

  // 订单号 + 手机号后四位查询：走独立查询服务，无需邮箱与订单密码。
  const loadOrder = async () => {
    loading.value = true
    hasSearched.value = true
    try {
      const response = await guestOrderAPI.lookup(orderNo.value, last4.value)
      const data = response.data.data
      orders.value = data ? [data] : []
      if (!data) {
        error.value = t('guestOrders.errors.notFound')
      }
    } catch (err: any) {
      orders.value = []
      error.value = err?.message || t('guestOrders.errors.searchFailed')
    } finally {
      loading.value = false
    }
  }

  const emptyMessage = computed(() => {
    // 只有查过之后才谈「未找到匹配订单」；没查过就是引导态。
    if (hasSearched.value) {
      return t('guestOrders.emptyOrderNo')
    }
    return t('guestOrders.empty')
  })


  const statusLabel = (status: string) => orderStatusLabel(t, status)
  const statusVariant = (status: string) => orderStatusVariant(status)

  // vault 模板：BadgeTone → vault pill 类名（classic 不使用）
  const statusPillClass = (status?: string) => {
    const map: Record<string, string> = {
      success: 'pill-done',
      warning: 'pill-low',
      danger: 'pill-sale',
      info: 'pill-stock',
      accent: 'pill-sale',
      neutral: 'pill-out',
    }
    return map[orderStatusVariant(status)] || 'pill-out'
  }

  const formatMoney = (amount?: string, currency?: string) => {
    if (amount === null || amount === undefined || amount === '') return '-'
    if (currency === null || currency === undefined || currency === '') {
      return String(amount)
    }
    return `${amount} ${currency}`
  }

  const formatDiscountMoney = (amount?: string, currency?: string) => {
    return hasDiscountAmount(amount) ? `-${formatMoney(amount, currency)}` : formatMoney(amount, currency)
  }

  const hasDiscountAmount = (amount?: string) => {
    if (amount === null || amount === undefined || amount === '') return false
    const valueCents = amountToCents(amount)
    return valueCents !== null && valueCents > 0
  }

  const hasDiscount = (order: any) => {
    if (!order) return false
    return hasDiscountAmount(order.discount_amount) || hasDiscountAmount(order.promotion_discount_amount)
  }

  const formatDate = (raw?: string) => formatSiteDateTime(raw, appStore.locale)

  onMounted(() => {
    loadSavedAuth()
  })

  return {
    savedAuth,
    email,
    last4,
    orderNo,
    loading,
    error,
    orders,
    hasSearched,
    hasSavedAuth,
    clearSaved,
    handleSearch,
    emptyMessage,
    statusLabel,
    statusVariant,
    statusPillClass,
    formatMoney,
    formatDiscountMoney,
    hasDiscountAmount,
    hasDiscount,
    formatDate,
  }
}
