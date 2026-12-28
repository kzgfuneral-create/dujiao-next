import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useHead } from '@unhead/vue'
import { useAppStore } from '../stores/app'
import { productAPI, facetAPI } from '../api'
import { getImageUrl } from '../utils/image'
import { useCartStore } from '../stores/cart'
import { useBuyNowStore } from '../stores/buyNow'
import { useUserAuthStore } from '../stores/userAuth'
import { useUserProfileStore } from '../stores/userProfile'
import { debounceAsync } from '../utils/debounce'
import { buildSkuDisplayText, normalizeSkuId } from '../utils/sku'
import { resolveProductInfo } from '../utils/productInfo'
import { groupFacetValuesById, type Facet, type FacetValueGroup } from '../utils/facets'
import { normalizeAutoStock, resolveSkuAvailableStock, resolveSkuPurchaseLimit, resolveSkuStockDisplay, type PublicStockDisplay } from '../utils/publicStock'
import { useLocalized, useProductLabels } from './useProduct'
import { toast } from './useToast'
import { useAffiliateProductLink } from './useAffiliateProductLink'
import { hasExistingProductJsonLd, PRODUCT_JSON_LD_KEY } from '../utils/productJsonLd'
import { applyStorefrontProductCopy, compressProductImageUrl } from '../utils/storefrontCopy'

/**
 * 商品详情页的全部业务逻辑（数据加载、SKU/数量、促销/会员/批发定价、库存约束、
 * 加购 / 立即购买、SEO/JSON-LD）。classic 与 vault 模板共用此 composable，
 * 仅各自负责 markup，保证功能严格一致。
 *
 * 视图专属的移动端购买条（IntersectionObserver + DOM ref）仍留在各视图中，
 * 通过 options.onLoaded 在商品加载完成后回调以初始化。
 */
export function useProductDetail(options: { onLoaded?: () => void } = {}) {
  const route = useRoute()
  const router = useRouter()
  const { t } = useI18n()
  const appStore = useAppStore()
  const cartStore = useCartStore()
  const buyNowStore = useBuyNowStore()
  const userAuthStore = useUserAuthStore()
  const userProfileStore = useUserProfileStore()

  const { getLocalizedText, getCategoryName, siteCurrency, formatPrice } = useLocalized()
  const {
    getPurchaseTypeLabel, getFulfillmentTypeLabel, getStockBadgeVariant, getStockStatusLabel,
    hasPromotionPrice, getPromotionPriceAmount, getPromotionSaveAmount,
    hasSkuPromotionPrice, getSkuPromotionPriceAmount, getSkuPromotionSaveAmount,
    hasPromotionRules, getPromotionRules, hasWholesalePrices, getWholesalePrices,
    resolveWholesalePriceAmount, resolveMemberPriceAmount,
  } = useProductLabels()

  const formatPromotionRule = (rule: any) => {
    const amount = formatPrice(rule.min_amount, siteCurrency.value)
    const value = rule.type === 'percent' ? String(rule.value) : formatPrice(rule.value, siteCurrency.value)
    const hasMin = Number(rule.min_amount) > 0
    switch (rule.type) {
      case 'percent':
        return hasMin ? t('products.promotionHintPercent', { amount, value }) : t('products.promotionHintPercentNoMin', { value })
      case 'fixed':
        return hasMin ? t('products.promotionHintFixed', { amount, value }) : t('products.promotionHintFixedNoMin', { value })
      case 'special_price':
        return hasMin ? t('products.promotionHintSpecial', { amount, value }) : t('products.promotionHintSpecialNoMin', { value })
      default:
        return rule.name || ''
    }
  }

  const loading = ref(true)
  const product = ref<any>(null)
  const { canShareAffiliateLink, copyAffiliateLink, affiliateRateHint } = useAffiliateProductLink(
    computed(() => String(product.value?.slug || '')),
    { productId: () => Number(product.value?.id || 0), skuId: () => selectedSkuId.value },
  )
  const relatedPosts = computed<any[]>(() => product.value?.related_posts || [])
  // 类目面包屑链（根→当前）：后端在详情响应里给出 category_path，父链断裂时只含可解析部分
  const fullCategoryPath = computed<any[]>(() => {
    const path = product.value?.category_path
    return Array.isArray(path) ? path.filter((node: any) => node && node.id) : []
  })
  /**
   * 详情页展示用的类目面包屑（只保留祖先类目）。
   *
   * category_path 的最后一级就是商品当前所属类目，它在购买区已经由
   * categoryName 单独展示（面包屑末级 + 分类标签 + 标题会在标题上方
   * 连着重复同一个类目名）。这里把末级摘掉，面包屑只负责「上级类目」
   * 的路径导航，类目名在全页只保留一处。
   */
  const categoryPath = computed<any[]>(() => {
    const path = fullCategoryPath.value
    const currentId = Number(product.value?.category?.id)
    if (path.length === 0) return path
    const last = path[path.length - 1]
    const lastId = Number(last?.id)
    // 末级与当前类目一致 → 视为同一个类目，去重
    if (Number.isFinite(currentId) && currentId > 0 && lastId === currentId) {
      return path.slice(0, -1)
    }
    return path
  })
  // 商品命中的筛选取值 ID：后端只给 ID，可读文案由 /public/facets 字典还原
  const facetValueIDs = computed<number[]>(() => {
    const raw = product.value?.facet_value_ids
    if (!Array.isArray(raw)) return []
    return raw.map((value: any) => Number(value)).filter((value: number) => Number.isFinite(value) && value > 0)
  })
  // 维度字典缓存：详情页要把 facet_value_ids 还原成可读文案，需要 /public/facets
  const facetDictionary = ref<Facet[]>([])
  /**
   * 详情页展示的维度取值分组。
   *
   * 「地区（region）」维度在列表页是筛选项（?facets=region:hk），但在详情页
   * 它命中的取值与商品分类名、标题里的地区是同一件事（例：分类「香港」+
   * 地区取值「香港」+ 标题「香港 20GB · 365天」），三者会在标题上方连着
   * 重复出现三次。这里把地区维度从详情页的取值分组里去掉，只保留一处地区名。
   */
  const productFacetGroups = computed<FacetValueGroup[]>(() =>
    groupFacetValuesById(facetDictionary.value, facetValueIDs.value).filter(
      (group) => group.slug !== 'region',
    ),
  )

  // 拉取维度字典（仅当商品确实命中了取值时才需要，避免多余请求）
  const loadFacetDictionary = async () => {
    if (facetDictionary.value.length > 0) return
    try {
      const response = await facetAPI.list()
      const data = response?.data?.data
      const rows = Array.isArray(data?.facets) ? data.facets : Array.isArray(data) ? data : []
      facetDictionary.value = rows
        .filter((row: any) => Boolean(row?.slug))
        .map((row: any) => ({
          id: row.id,
          slug: String(row.slug),
          name: row.name,
          icon: row.icon,
          sort_order: row.sort_order,
          values: Array.isArray(row.values)
            ? row.values
                .filter((value: any) => Boolean(value?.slug))
                .map((value: any) => ({
                  id: value.id,
                  slug: String(value.slug),
                  name: value.name,
                  sort_order: value.sort_order,
                  product_count: Number(value.product_count || 0),
                }))
            : [],
        }))
    } catch (error) {
      // 维度接口不可用时不影响商品主体展示，静默降级
      console.error('Failed to load facet dictionary:', error)
      facetDictionary.value = []
    }
  }
  // 商品信息（核心信息 / 套餐 / 资费 / 续费 / 提醒）——多语言对象，按当前 locale 取
  const productInfo = computed(() => resolveProductInfo(product.value?.product_info, appStore.locale))
  const formatRelatedPostDate = (dateString: string) => {
    if (!dateString) return ''
    const date = new Date(dateString)
    return date.toLocaleDateString(appStore.locale, { year: 'numeric', month: 'long', day: 'numeric' })
  }
  const currentImage = ref<string>('')
  const selectedSkuId = ref(0)
  const quantity = ref(1)
  const purchaseWarning = ref('')

  const activeSkus = computed(() => {
    const rows = Array.isArray(product.value?.skus) ? product.value.skus : []
    return rows.filter((sku: any) => Boolean(sku?.is_active))
  })

  const selectedSku = computed(() => {
    if (selectedSkuId.value <= 0) return null
    return activeSkus.value.find((sku: any) => normalizeSkuId(sku?.id) === selectedSkuId.value) || null
  })

  // 会员价相关
  const userMemberLevelId = computed(() => Number(userAuthStore.user?.member_level_id || 0))

  const currentMemberDiscountRate = computed(() => {
    if (!userMemberLevelId.value) return 0
    const level = userProfileStore.memberLevels.find((item: any) => Number(item?.id || 0) === userMemberLevelId.value)
    return Number(level?.discount_rate || 0)
  })

  const ensureMemberLevels = () => {
    void userProfileStore.loadMyProductPrices()
    if (userMemberLevelId.value > 0 && userProfileStore.memberLevels.length === 0) {
      void userProfileStore.loadMemberLevels()
    }
  }

  const getMemberPriceForSku = (skuId: number, basePrice: any): number | null => {
    const price = resolveMemberPriceAmount(
      product.value, skuId, basePrice, userMemberLevelId.value, currentMemberDiscountRate.value,
      userAuthStore.isAuthenticated ? userProfileStore.myProductPrices : [],
    )
    return price === null ? null : Number(price)
  }

  const selectedSkuMemberPrice = computed(() => {
    if (!selectedSku.value) return null
    const skuId = normalizeSkuId(selectedSku.value.id)
    return getMemberPriceForSku(skuId, selectedSku.value.price_amount)
  })

  const hasMemberPrice = computed(() => {
    if (!selectedSkuMemberPrice.value) return false
    const basePrice = Number(selectedSku.value?.price_amount || 0)
    return selectedSkuMemberPrice.value < basePrice
  })

  const selectedSkuWholesaleRules = computed(() => {
    if (!product.value || !selectedSku.value) return []
    return getWholesalePrices(
      product.value,
      normalizeSkuId(selectedSku.value.id),
      selectedSku.value.sku_code,
    )
  })

  const selectedSkuWholesalePrice = computed(() => {
    if (!product.value || !selectedSku.value) return null
    return resolveWholesalePriceAmount(
      product.value,
      selectedSku.value.price_amount,
      quantity.value,
      normalizeSkuId(selectedSku.value.id),
      selectedSku.value.sku_code,
      quantity.value,
    )
  })

  const hasSelectedSkuWholesalePrice = computed(() => {
    if (!selectedSku.value || !selectedSkuWholesalePrice.value) return false
    const comparisonPrice = hasSkuPromotionPrice(selectedSku.value)
      ? Number(getSkuPromotionPriceAmount(selectedSku.value))
      : Number(selectedSku.value.price_amount || 0)
    return Number(selectedSkuWholesalePrice.value) < comparisonPrice
  })

  const selectedSkuWholesaleMemberPrice = computed(() => {
    if (!product.value || !selectedSku.value || !selectedSkuWholesalePrice.value) return null
    const skuId = normalizeSkuId(selectedSku.value.id)
    return getMemberPriceForSku(skuId, selectedSkuWholesalePrice.value)
  })

  const selectedSkuWholesaleFinalIsMember = computed(() => {
    return hasSelectedSkuWholesalePrice.value && selectedSkuWholesaleMemberPrice.value !== null
  })

  const selectedSkuWholesaleFinalPrice = computed(() => {
    if (!hasSelectedSkuWholesalePrice.value || selectedSkuWholesalePrice.value === null) return null
    if (selectedSkuWholesaleMemberPrice.value !== null) return selectedSkuWholesaleMemberPrice.value
    return selectedSkuWholesalePrice.value
  })

  const selectedSkuPromotionPrice = computed(() => {
    if (!selectedSku.value || !hasSkuPromotionPrice(selectedSku.value)) return null
    return getSkuPromotionPriceAmount(selectedSku.value)
  })

  const selectedSkuPromotionMemberPrice = computed(() => {
    if (!product.value || !selectedSku.value || selectedSkuPromotionPrice.value === null) return null
    const skuId = normalizeSkuId(selectedSku.value.id)
    return getMemberPriceForSku(skuId, selectedSkuPromotionPrice.value)
  })

  const selectedSkuPromotionFinalIsMember = computed(() => selectedSkuPromotionMemberPrice.value !== null)

  const selectedSkuPromotionFinalPrice = computed(() => {
    if (selectedSkuPromotionPrice.value === null) return null
    if (selectedSkuPromotionMemberPrice.value !== null) return selectedSkuPromotionMemberPrice.value
    return selectedSkuPromotionPrice.value
  })

  const showSelectedSkuMemberBadge = computed(() => {
    if (!selectedSku.value) return false
    if (hasSelectedSkuWholesalePrice.value) return selectedSkuWholesaleFinalIsMember.value
    if (hasSkuPromotionPrice(selectedSku.value)) return selectedSkuPromotionFinalIsMember.value
    return hasMemberPrice.value
  })

  const formatWholesaleTier = (tier: any) => {
    return t('products.wholesaleTier', {
      count: Number(tier?.min_quantity || 0),
      price: formatPrice(tier?.unit_price, siteCurrency.value),
    })
  }

  const normalizeStockNumber = (value: unknown) => {
    const numberValue = Number(value)
    if (!Number.isFinite(numberValue)) return 0
    return Math.max(Math.floor(numberValue), 0)
  }

  const normalizeManualStockTotal = (value: unknown) => {
    const numberValue = Number(value)
    if (!Number.isFinite(numberValue)) return 0
    const integerValue = Math.floor(numberValue)
    if (integerValue === -1) return -1
    return Math.max(integerValue, 0)
  }

  const normalizeOptionalLimitNumber = (value: unknown) => {
    const numberValue = Number(value)
    if (!Number.isFinite(numberValue)) return null
    const integerValue = Math.floor(numberValue)
    if (integerValue <= 0) return null
    return integerValue
  }

  const shouldEnforceSkuStock = (sku: any) => {
    if (!sku) return false
    if (sku?.stock_quantity_hidden === true || product.value?.stock_quantity_hidden === true) return false
    if (product.value?.fulfillment_type === 'auto') return true
    if (product.value?.fulfillment_type === 'upstream') return true
    if (product.value?.fulfillment_type !== 'manual') return false
    const total = normalizeManualStockTotal(sku?.manual_stock_total)
    if (total === -1) return false
    return true
  }

  const skuAvailableStock = (sku: any) => {
    if (!sku) return 0
    if (!shouldEnforceSkuStock(sku) && !sku?.stock_quantity_hidden) return null
    return resolveSkuAvailableStock(product.value, sku)
  }

  const isSkuPurchasable = (sku: any) => {
    const available = skuAvailableStock(sku)
    if (available === null) return true
    return available > 0
  }

  const formatSkuStockDisplay = (display: PublicStockDisplay) => {
    switch (display.kind) {
      case 'unlimited':
        return t('productDetail.skuStockUnlimited')
      case 'out':
        return t('productDetail.skuStockOut')
      case 'remaining':
        return t('productDetail.skuStockRemaining', { count: display.count })
      case 'low_stock':
        return t('productDetail.skuStockLow')
      case 'hidden':
        return t('productDetail.skuStockHidden')
      case 'range':
        return t('productDetail.skuStockRange', { min: display.min, max: display.max })
      case 'range_plus':
        return t('productDetail.skuStockRangePlus', { min: display.min })
      case 'in_stock':
      default:
        return t('productDetail.skuStockInStock')
    }
  }

  const skuStockText = (sku: any) => {
    const display = resolveSkuStockDisplay(product.value, sku)
    return formatSkuStockDisplay(display)
  }

  const skuStockBadgeClass = (sku: any) => {
    const display = resolveSkuStockDisplay(product.value, sku)
    if (display.kind === 'unlimited' || display.kind === 'hidden') return 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
    if (display.kind === 'out') return 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
    if (display.kind === 'low_stock' || (display.kind === 'range' && display.max <= 5)) return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300'
    return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
  }

  const quantityEffectiveLimit = computed(() => {
    const sku = selectedSku.value
    // purchase_limit 是服务端下发的真实可售上限，不受库存展示模式掩码影响；
    // 展示数量被隐藏时 skuAvailableStock 返回 null，只能靠它钳制数量。
    const purchaseLimit = resolveSkuPurchaseLimit(sku)
    const available = skuAvailableStock(sku)
    const productLimit = normalizeOptionalLimitNumber(product.value?.max_purchase_quantity)
    let limit: number | null = productLimit
    const stockLimit = purchaseLimit !== null ? purchaseLimit : available
    if (stockLimit !== null) {
      limit = limit === null ? stockLimit : Math.min(limit, stockLimit)
    }
    return limit
  })

  const quantityEffectiveMin = computed(() => {
    const productMin = normalizeOptionalLimitNumber(product.value?.min_purchase_quantity)
    return productMin && productMin > 0 ? productMin : 1
  })

  const handleQuantityInput = (event: Event) => {
    const val = parseInt((event.target as HTMLInputElement).value, 10)
    const minimum = quantityEffectiveMin.value
    if (isNaN(val) || val < minimum) {
      quantity.value = minimum
    } else if (quantityEffectiveLimit.value !== null && val > quantityEffectiveLimit.value) {
      quantity.value = quantityEffectiveLimit.value
    } else {
      quantity.value = val
    }
  }

  const purchaseType = computed(() => product.value?.purchase_type || 'member')
  const requiresLogin = computed(() => purchaseType.value === 'member' && !userAuthStore.isAuthenticated)
  const requiresSKUSelection = computed(() => activeSkus.value.length > 1 && !selectedSku.value)
  const stockBelowMinPurchase = computed(() => {
    const limit = quantityEffectiveLimit.value
    if (limit === null) return false
    return limit < quantityEffectiveMin.value
  })
  const canPurchase = computed(() => {
    if (!product.value) return false
    if (activeSkus.value.length === 0) return false
    if (product.value.is_sold_out) return false
    if (requiresSKUSelection.value) return false
    if (product.value.stock_status === 'out_of_stock') return false
    if (selectedSku.value && !isSkuPurchasable(selectedSku.value)) return false
    if (stockBelowMinPurchase.value) return false
    return true
  })
  const cannotPurchaseReason = computed(() => {
    if (!product.value) return ''
    if (requiresLogin.value) return ''
    if (requiresSKUSelection.value) return t('productDetail.skuRequired')
    if (stockBelowMinPurchase.value) return t('productDetail.stockBelowMinPurchase', { count: quantityEffectiveMin.value })
    if (canPurchase.value) return ''
    return t('productDetail.stockUnavailable')
  })
  const categoryName = computed(() => {
    const category = product.value?.category
    return category ? getCategoryName(category) : ''
  })

  /**
   * 返回商品列表的目标路由。
   * 优先级：
   *   1. 浏览器历史的上一页是列表页 → 直接回去（保留 ?page= 等 query）
   *   2. 商品所属分类有 slug → 跳到该分类页
   *   3. 兜底 → /products
   */
  const LIST_ROUTE_NAMES = new Set(['home', 'products', 'category-products'])
  const backToListTo = computed<string | object>(() => {
    const back = (history.state as Record<string, unknown>)?.back
    if (typeof back === 'string' && back) {
      try {
        const resolved = router.resolve(back)
        if (LIST_ROUTE_NAMES.has(String(resolved.name))) {
          return back
        }
      } catch {
        // 无法解析时忽略，走后续兜底
      }
    }
    const categorySlug = product.value?.category?.slug
    if (categorySlug) {
      return { name: 'category-products', params: { slug: categorySlug } }
    }
    return '/products'
  })

  const images = computed(() => {
    if (!product.value?.images) return []
    let imageArray: string[] = []
    if (Array.isArray(product.value.images)) {
      imageArray = product.value.images
    } else if (product.value.images.images && Array.isArray(product.value.images.images)) {
      imageArray = product.value.images.images
    }
    return imageArray.map(img => compressProductImageUrl(getImageUrl(img)))
  })

  const skuDisplayText = (sku: any) => {
    return buildSkuDisplayText({
      skuCode: sku?.sku_code,
      specValues: sku?.spec_values,
      fallback: t('productDetail.skuFallback'),
      locale: appStore.locale,
    })
  }

  const syncSelectedSku = () => {
    const rows = activeSkus.value
    if (rows.length === 0) {
      selectedSkuId.value = 0
      return
    }
    if (rows.length === 1) {
      selectedSkuId.value = normalizeSkuId(rows[0]?.id)
      return
    }
    if (rows.some((sku: any) => normalizeSkuId(sku?.id) === selectedSkuId.value)) {
      return
    }
    const firstAvailable = rows.find((sku: any) => isSkuPurchasable(sku))
    if (firstAvailable) {
      selectedSkuId.value = normalizeSkuId(firstAvailable?.id)
      return
    }
    selectedSkuId.value = normalizeSkuId(rows[0]?.id)
  }

  const selectedCartQuantity = () => {
    if (!product.value || !selectedSku.value) return 0
    const productId = Number(product.value.id || 0)
    const skuId = normalizeSkuId(selectedSku.value?.id)
    if (productId <= 0 || skuId <= 0) return 0
    const matched = cartStore.items.find((item) => item.productId === productId && normalizeSkuId(item.skuId) === skuId)
    return Number(matched?.quantity || 0)
  }

  const buildItemPayload = (sku: any) => ({
    productId: product.value.id,
    skuId: normalizeSkuId(sku?.id),
    skuCode: String(sku?.sku_code || ''),
    skuSpecValues: (sku?.spec_values && typeof sku.spec_values === 'object') ? sku.spec_values : undefined,
    skuManualStockTotal: normalizeManualStockTotal(sku?.manual_stock_total),
    skuManualStockLocked: normalizeStockNumber(sku?.manual_stock_locked),
    skuManualStockSold: normalizeStockNumber(sku?.manual_stock_sold),
    skuAutoStockAvailable: normalizeAutoStock(sku?.auto_stock_available),
    skuUpstreamStock: normalizeManualStockTotal(sku?.upstream_stock),
    skuStockStatus: String(sku?.stock_status || ''),
    skuStockDisplayMode: String(sku?.stock_display_mode || product.value?.stock_display_mode || ''),
    skuStockDisplay: String(sku?.stock_display || ''),
    skuStockRangeMin: normalizeStockNumber(sku?.stock_range_min) || undefined,
    skuStockRangeMax: normalizeStockNumber(sku?.stock_range_max) || undefined,
    skuStockQuantityHidden: Boolean(sku?.stock_quantity_hidden || product.value?.stock_quantity_hidden),
    skuStockEnforced: shouldEnforceSkuStock(sku),
    slug: product.value.slug,
    title: product.value.title,
    priceAmount: String(sku?.price_amount || product.value.price_amount || '0.00'),
    wholesalePrices: Array.isArray(product.value.wholesale_prices) ? product.value.wholesale_prices : undefined,
    image: images.value[0],
    minPurchaseQuantity: normalizeOptionalLimitNumber(product.value.min_purchase_quantity) ?? undefined,
    maxPurchaseQuantity: normalizeOptionalLimitNumber(product.value.max_purchase_quantity) ?? undefined,
    purchaseType: product.value.purchase_type,
    fulfillmentType: product.value.fulfillment_type,
    manualFormSchema: product.value.manual_form_schema || {},
    paymentChannelIds: Array.isArray(product.value.payment_channel_ids) && product.value.payment_channel_ids.length > 0 ? product.value.payment_channel_ids : undefined,
    quantity: quantity.value,
  })

  const addToCart = () => {
    if (!product.value) return
    if (!canPurchase.value) return
    purchaseWarning.value = ''
    if (requiresLogin.value) {
      router.push(`/auth/login?redirect=${encodeURIComponent(route.fullPath)}`)
      return
    }
    const sku = selectedSku.value
    const available = skuAvailableStock(sku)
    const cartQty = selectedCartQuantity()
    const nextQuantity = cartQty + quantity.value
    const productLimit = normalizeOptionalLimitNumber(product.value?.max_purchase_quantity)
    let effectiveLimit: number | null = productLimit
    if (available !== null) {
      effectiveLimit = effectiveLimit === null ? available : Math.min(effectiveLimit, available)
    }
    if (effectiveLimit !== null && nextQuantity > effectiveLimit) {
      if (available !== null && effectiveLimit === available && (productLimit === null || available <= productLimit)) {
        purchaseWarning.value = available > 0
          ? (cartQty > 0
              ? t('productDetail.addCartStockExceededWithCart', { count: available, cartCount: cartQty })
              : t('productDetail.addCartStockExceeded', { count: available }))
          : t('productDetail.stockUnavailable')
        return
      }
      purchaseWarning.value = cartQty > 0
        ? t('productDetail.addCartLimitExceededWithCart', { count: effectiveLimit, cartCount: cartQty })
        : t('productDetail.addCartLimitExceeded', { count: effectiveLimit })
      return
    }
    cartStore.addItem(buildItemPayload(sku), quantity.value)
    toast.success(t('toast.addedToCart'))
  }

  const buyNow = () => {
    purchaseWarning.value = ''
    if (!canPurchase.value) return
    if (!product.value) return
    if (requiresLogin.value) {
      router.push(`/auth/login?redirect=${encodeURIComponent(route.fullPath)}`)
      return
    }

    const sku = selectedSku.value
    const available = skuAvailableStock(sku)
    const productLimit = normalizeOptionalLimitNumber(product.value?.max_purchase_quantity)
    let limit: number | null = productLimit
    if (available !== null) {
      limit = limit === null ? available : Math.min(limit, available)
    }
    if (limit !== null && quantity.value > limit) {
      purchaseWarning.value = available !== null && limit === available
        ? (available > 0 ? t('productDetail.addCartStockExceeded', { count: available }) : t('productDetail.stockUnavailable'))
        : t('productDetail.addCartLimitExceeded', { count: limit })
      return
    }

    buyNowStore.setItem(buildItemPayload(sku))
    router.push('/checkout?mode=buynow')
  }

  // 移动端购买条价格展示
  const mobileBarShowMemberPrice = computed(() => {
    if (!selectedSku.value) return false
    if (hasSelectedSkuWholesalePrice.value) return selectedSkuWholesaleFinalIsMember.value
    if (hasSkuPromotionPrice(selectedSku.value)) return selectedSkuPromotionFinalIsMember.value
    return hasMemberPrice.value
  })
  const mobileBarMemberPriceDisplay = computed(() => {
    if (hasSelectedSkuWholesalePrice.value && selectedSkuWholesaleFinalIsMember.value) {
      return formatPrice(selectedSkuWholesaleFinalPrice.value, siteCurrency.value)
    }
    if (selectedSku.value && hasSkuPromotionPrice(selectedSku.value) && selectedSkuPromotionFinalIsMember.value) {
      return formatPrice(selectedSkuPromotionFinalPrice.value, siteCurrency.value)
    }
    if (!selectedSkuMemberPrice.value) return ''
    return formatPrice(selectedSkuMemberPrice.value, siteCurrency.value)
  })
  const mobileBarShowSkuPromotionPrice = computed(() => {
    if (mobileBarShowMemberPrice.value) return false
    if (hasSelectedSkuWholesalePrice.value) return false
    return !!selectedSku.value && hasSkuPromotionPrice(selectedSku.value)
  })
  const mobileBarSkuPromotionPriceDisplay = computed(() => {
    if (!selectedSku.value) return ''
    return formatPrice(getSkuPromotionPriceAmount(selectedSku.value), siteCurrency.value)
  })
  const mobileBarShowSkuPrice = computed(() => {
    if (mobileBarShowMemberPrice.value || mobileBarShowSkuPromotionPrice.value) return false
    return !!selectedSku.value
  })
  const mobileBarSkuPriceDisplay = computed(() => {
    if (!selectedSku.value) return ''
    return formatPrice(selectedSku.value.price_amount, siteCurrency.value)
  })
  const mobileBarShowProductPromotionPrice = computed(() => {
    if (selectedSku.value) return false
    return product.value ? hasPromotionPrice(product.value) : false
  })
  const mobileBarProductPromotionPriceDisplay = computed(() => {
    if (!product.value) return ''
    return formatPrice(getPromotionPriceAmount(product.value), siteCurrency.value)
  })
  const mobileBarProductPriceDisplay = computed(() => {
    if (!product.value) return ''
    return formatPrice(product.value.price_amount, siteCurrency.value)
  })

  const goLogin = () => {
    router.push(`/auth/login?redirect=${encodeURIComponent(route.fullPath)}`)
  }

  // 请求序号：SPA 路由切换商品时并发请求可能乱序返回，只有最新一次的结果才允许写入 state
  let loadToken = 0

  const loadProduct = async () => {
    const token = ++loadToken
    const slug = String(route.params.slug || '')
    loading.value = true
    try {
      const response = await productAPI.detail(slug)
      // 已有更新的请求发出，本次响应作废（避免旧商品数据覆盖新商品）
      if (token !== loadToken) return
      product.value = applyStorefrontProductCopy(response.data.data || null)
      if (facetValueIDs.value.length > 0) {
        await loadFacetDictionary()
        if (token !== loadToken) return
      }
      if (images.value.length > 0) {
        currentImage.value = images.value[0] || ''
      }
      syncSelectedSku()
      loading.value = false
      await nextTick()
      if (token !== loadToken) return
      options.onLoaded?.()
    } catch (error) {
      if (token !== loadToken) return
      console.error('Failed to load product:', error)
      product.value = null
      selectedSkuId.value = 0
    } finally {
      if (token === loadToken) {
        loading.value = false
      }
    }
  }

  const debouncedLoadProduct = debounceAsync(loadProduct, 300)

  // 路由切换商品（SPA 内 /products/:slug → 另一个 slug）时重新加载。
  // 不监听 slug 的话页面会一直沿用上一个商品的数据（标题/描述/图片全部串台）。
  watch(
    () => route.params.slug,
    (slug, previousSlug) => {
      if (!slug || slug === previousSlug) return
      // 立即清空上一个商品的数据，避免新商品加载期间渲染旧商品的文案/图片
      product.value = null
      currentImage.value = ''
      selectedSkuId.value = 0
      quantity.value = 1
      purchaseWarning.value = ''
      loading.value = true
      void debouncedLoadProduct()
    },
  )

  const canonicalUrl = computed(() => {
    if (!product.value?.slug) return ''
    const fromConfig = String(appStore.config?.brand?.site_url || '').trim().replace(/\/+$/, '')
    const base = fromConfig || window.location.origin.replace(/\/+$/, '')
    return `${base}/products/${product.value.slug}`
  })

  /**
   * 商品为空（加载中 / 加载失败）时的标题回落值。
   *
   * unhead 的 title 是唯一标签，本 composable 的 title 会覆盖全局标题；
   * 如果这里返回空串，标题会一直停在“上一个商品”的标题上（路由切换竞态）。
   * 因此回落到站点标题（与 appStore 的全局逻辑一致）。
   */
  const fallbackTitle = computed(() => {
    const seo = appStore.config?.seo
    const localized = getLocalizedText(seo?.title)
    if (localized) return localized
    return String(appStore.config?.brand?.site_name || '').trim() || 'Dujiao-Next'
  })

  useHead({
    // product 为空时回落到站点标题，避免沿用上一个商品的标题
    title: () => product.value ? getLocalizedText(product.value.title) : fallbackTitle.value,
    link: () => {
      if (!canonicalUrl.value) return []
      return [{ rel: 'canonical', href: canonicalUrl.value }]
    },
    meta: () => {
      if (!product.value) return []
      const seoMeta = product.value.seo_meta || {}
      const seoKeywords = getLocalizedText(seoMeta.keywords) || (typeof seoMeta.keywords === 'string' ? seoMeta.keywords : '')
      const seoDescription = getLocalizedText(seoMeta.description) || (typeof seoMeta.description === 'string' ? seoMeta.description : '')
      const tags = []

      if (seoKeywords) tags.push({ name: 'keywords', content: seoKeywords })
      if (seoDescription) tags.push({ name: 'description', content: seoDescription })

      tags.push({ property: 'og:type', content: 'product' })
      if (product.value.title) {
        tags.push({ property: 'og:title', content: getLocalizedText(product.value.title) })
      }
      if (seoDescription) {
        tags.push({ property: 'og:description', content: seoDescription })
      }
      if (images.value && images.value.length > 0) {
        tags.push({ property: 'og:image', content: images.value[0] })
      }
      if (canonicalUrl.value) {
        tags.push({ property: 'og:url', content: canonicalUrl.value })
      }

      tags.push({ name: 'twitter:card', content: 'summary_large_image' })
      if (product.value.title) {
        tags.push({ name: 'twitter:title', content: getLocalizedText(product.value.title) })
      }
      if (seoDescription) {
        tags.push({ name: 'twitter:description', content: seoDescription })
      }
      if (images.value && images.value.length > 0) {
        tags.push({ name: 'twitter:image', content: images.value[0] })
      }

      return tags
    },
    script: () => {
      if (!product.value) return []
      // 预渲染的静态 HTML 里已经带了一份 Product JSON-LD（给不执行 JS 的抓取器用），
      // 已存在时不再注入第二份，避免页面出现重复的 Product 结构化数据。
      if (hasExistingProductJsonLd()) return []
      const title = getLocalizedText(product.value.title)
      const seoMeta = product.value.seo_meta || {}
      const description = getLocalizedText(seoMeta.description) || (typeof seoMeta.description === 'string' ? seoMeta.description : '')
      const priceAmount = product.value.price_amount || '0'
      const currency = siteCurrency.value || 'CNY'

      const jsonLd: Record<string, any> = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: title,
        url: canonicalUrl.value || window.location.href,
        offers: {
          '@type': 'Offer',
          price: priceAmount,
          priceCurrency: currency,
          availability: product.value.stock_status === 'out_of_stock'
            ? 'https://schema.org/OutOfStock'
            : 'https://schema.org/InStock',
        },
      }
      if (description) jsonLd.description = description
      if (images.value.length > 0) jsonLd.image = images.value
      if (product.value.category?.name) {
        jsonLd.category = getLocalizedText(product.value.category.name)
      }

      return [{
        key: PRODUCT_JSON_LD_KEY,
        type: 'application/ld+json',
        innerHTML: JSON.stringify(jsonLd),
      }]
    },
  })

  onMounted(() => {
    loadProduct()
    ensureMemberLevels()
  })

  watch(userMemberLevelId, () => {
    ensureMemberLevels()
  })

  watch(() => userAuthStore.user?.id, () => {
    ensureMemberLevels()
  })

  watch(
    () => selectedSkuId.value,
    () => {
      purchaseWarning.value = ''
      quantity.value = quantityEffectiveMin.value
    }
  )

  watch(quantityEffectiveMin, (minimum) => {
    if (minimum > quantity.value) {
      quantity.value = minimum
    }
  })

  watch(quantityEffectiveLimit, (limit) => {
    if (limit !== null && quantity.value > limit) {
      quantity.value = Math.max(quantityEffectiveMin.value, limit)
    }
  })

  onUnmounted(() => {
    debouncedLoadProduct.cancel()
  })

  return {
    // 国际化/格式化（模板需要）
    getLocalizedText, siteCurrency, formatPrice,
    getPurchaseTypeLabel, getFulfillmentTypeLabel, getStockBadgeVariant, getStockStatusLabel,
    hasPromotionPrice, getPromotionPriceAmount, getPromotionSaveAmount,
    hasSkuPromotionPrice, getSkuPromotionPriceAmount, getSkuPromotionSaveAmount,
    hasPromotionRules, getPromotionRules, hasWholesalePrices, getWholesalePrices,
    formatPromotionRule, formatWholesaleTier, formatRelatedPostDate,
    normalizeSkuId,
    // 状态
    loading, product, productInfo, relatedPosts, currentImage, selectedSkuId, quantity, purchaseWarning,
    activeSkus, selectedSku,
    // 价格计算
    selectedSkuMemberPrice, hasMemberPrice,
    hasSelectedSkuWholesalePrice, selectedSkuWholesaleFinalIsMember, selectedSkuWholesaleFinalPrice,
    selectedSkuWholesaleRules,
    selectedSkuPromotionPrice, selectedSkuPromotionFinalIsMember, selectedSkuPromotionFinalPrice,
    showSelectedSkuMemberBadge,
    // SKU / 库存 / 数量
    isSkuPurchasable, skuDisplayText, skuStockText, skuStockBadgeClass,
    quantityEffectiveLimit, quantityEffectiveMin, handleQuantityInput,
    // 购买能力
    purchaseType, requiresLogin, requiresSKUSelection, canPurchase, cannotPurchaseReason,
    categoryName, images,
    // 类目层级与筛选维度（面包屑 + 命中属性）
    categoryPath, facetValueIDs, productFacetGroups,
    backToListTo,
    // 动作
    addToCart, buyNow, goLogin, loadProduct,
    // 推广返利：复制带推广码的单品链接
    canShareAffiliateLink, copyAffiliateLink, affiliateRateHint,
    // 移动端购买条
    mobileBarShowMemberPrice, mobileBarMemberPriceDisplay,
    mobileBarShowSkuPromotionPrice, mobileBarSkuPromotionPriceDisplay,
    mobileBarShowSkuPrice, mobileBarSkuPriceDisplay,
    mobileBarShowProductPromotionPrice, mobileBarProductPromotionPriceDisplay, mobileBarProductPriceDisplay,
  }
}
