<template>
  <section
    v-if="visiblePackages.length"
    class="rounded-[22px] border bg-card p-5 md:p-6"
    :aria-label="t('productInfo.packagesTitle')"
  >
    <h2 class="mb-3 text-[17px] font-bold tracking-tight md:text-[19px]">
      {{ t('productInfo.packagesTitle') }}
    </h2>
    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <article
        v-for="item in visiblePackages"
        :key="item.sku.id"
        class="flex flex-col rounded-2xl border p-4 transition-colors"
        :class="item.sku.id === selectedSkuId ? 'border-primary bg-primary/5' : 'border-border bg-background'"
      >
        <button
          type="button"
          class="text-left"
          :aria-pressed="item.sku.id === selectedSkuId"
          @click="emit('select', item.sku.id)"
        >
          <span class="block text-[15px] font-semibold leading-snug text-foreground">
            {{ item.title || item.sku.sku_code }}
          </span>
          <span v-if="item.data" class="mt-1 block text-[13px] text-muted-foreground">
            {{ t('productInfo.packageData') }}: {{ item.data }}
          </span>
          <span v-if="item.validity" class="mt-0.5 block text-[13px] text-muted-foreground">
            {{ t('productInfo.packageValidity') }}: {{ item.validity }}
          </span>
          <span v-if="item.region" class="mt-0.5 block text-[13px] text-muted-foreground">
            {{ t('productInfo.packageRegion') }}: {{ item.region }}
          </span>
          <span v-if="item.note" class="mt-0.5 block text-[13px] text-muted-foreground">
            {{ item.note }}
          </span>
        </button>

        <div class="mt-3 flex items-end justify-between gap-2 pt-1">
          <div class="min-w-0">
            <span class="block text-[16px] font-bold tabular-nums text-foreground">
              {{ formatPrice(item.price, siteCurrency) }}
            </span>
            <span
              class="mt-1 inline-flex rounded-full border px-2 py-0.5 text-[11px]"
              :class="stockBadgeClass(item.stock)"
            >
              {{ stockText(item.stock) }}
            </span>
          </div>
          <button
            type="button"
            class="shrink-0 rounded-full bg-foreground px-3 py-1.5 text-[12px] font-semibold text-background transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-40"
            :disabled="!item.purchasable"
            @click="emit('buy-now', item.sku.id)"
          >
            {{ t('productInfo.packageBuyNow') }}
          </button>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalized } from '../../composables/useProduct'
import { resolveSkuAvailableStock, resolveSkuStockDisplay, type PublicStockDisplay } from '../../utils/publicStock'
import type { ProductInfoPackage } from '../../utils/productInfo'

const props = defineProps<{
  /** product_info[locale].packages */
  packages: ProductInfoPackage[]
  /** 商品主体（提供 skus / 交付类型 / 库存展示口径） */
  product: any
  /** 当前选中的 SKU id */
  selectedSkuId?: number
}>()

const emit = defineEmits<{
  /** 选中该套餐对应的 SKU */
  select: [skuId: number]
  /** 立即购买该套餐对应的 SKU */
  'buy-now': [skuId: number]
}>()

const { t } = useI18n()
const { siteCurrency, formatPrice } = useLocalized()

const normalizeText = (value: unknown) => String(value ?? '').trim().toLowerCase()

const skuList = computed<any[]>(() => {
  const rows = props.product?.skus
  return Array.isArray(rows) ? rows : []
})

/** sku_code → SKU 的匹配（忽略大小写与首尾空格） */
const findSkuByCode = (skuCode: string) => {
  const target = normalizeText(skuCode)
  if (!target) return null
  return skuList.value.find((sku: any) => normalizeText(sku?.sku_code) === target) || null
}

/** 价格取实时 SKU 价格；促销价更低时用促销价 */
const resolvePrice = (sku: any) => {
  const base = Number(sku?.price_amount || 0)
  const promotion = Number(sku?.promotion_price_amount || 0)
  if (Number.isFinite(promotion) && promotion > 0 && promotion < base) return promotion
  return base
}

const resolveStock = (sku: any): PublicStockDisplay => resolveSkuStockDisplay(props.product, sku)

const visiblePackages = computed(() => {
  const rows: Array<{
    sku: any
    title: string
    data: string
    validity: string
    region: string
    note: string
    price: number
    stock: PublicStockDisplay
    purchasable: boolean
  }> = []
  for (const item of props.packages || []) {
    const sku = findSkuByCode(item.sku_code || '')
    // 找不到对应 SKU 的卡片跳过不渲染（不能显示死价格）
    if (!sku) continue
    const stock = resolveStock(sku)
    const available = resolveSkuAvailableStock(props.product, sku)
    rows.push({
      sku,
      title: item.title || '',
      data: item.data || '',
      validity: item.validity || '',
      region: item.region || '',
      note: item.note || '',
      price: resolvePrice(sku),
      stock,
      purchasable: available === null ? true : available > 0,
    })
  }
  return rows
})

const stockText = (display: PublicStockDisplay) => {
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
    default:
      return t('productDetail.skuStockInStock')
  }
}

const stockBadgeClass = (display: PublicStockDisplay) => {
  if (display.kind === 'unlimited' || display.kind === 'hidden') {
    return 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
  }
  if (display.kind === 'out') {
    return 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
  }
  if (display.kind === 'low_stock' || (display.kind === 'range' && display.max <= 5)) {
    return 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300'
  }
  return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
}
</script>
