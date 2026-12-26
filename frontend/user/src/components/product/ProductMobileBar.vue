<template>
  <Transition
    enter-active-class="transition duration-300 ease-out"
    enter-from-class="translate-y-full opacity-0"
    enter-to-class="translate-y-0 opacity-100"
    leave-active-class="transition duration-200 ease-in"
    leave-from-class="translate-y-0 opacity-100"
    leave-to-class="translate-y-full opacity-0">
    <div v-if="visible"
      class="lg:hidden fixed ox-fixed-bar left-0 right-0 z-[45] bg-card/95 backdrop-blur-xl border-t shadow-2xl theme-safe-bottom">
      <div class="px-4 py-3">
        <!-- 价格独占一行：窄屏（390px）下若与两个按钮同一行，金额会被 flex 挤压后 truncate，
             出现「198 CNY」显示成「1...」的问题。这里价格 shrink-0 且不截断，按钮另起一行。 -->
        <div class="flex flex-wrap items-baseline gap-x-2">
          <span v-if="showMemberPrice" class="shrink-0 whitespace-nowrap theme-price-sm text-amber-600 dark:text-amber-300">
            {{ memberPriceDisplay }}
          </span>
          <span v-else-if="showSkuPromotionPrice" class="shrink-0 whitespace-nowrap theme-price-sm text-rose-600 dark:text-rose-300">
            {{ skuPromotionPriceDisplay }}
          </span>
          <span v-else-if="showSkuPrice" class="shrink-0 whitespace-nowrap theme-price-sm text-primary">
            {{ skuPriceDisplay }}
          </span>
          <span v-else-if="showProductPromotionPrice" class="shrink-0 whitespace-nowrap theme-price-sm text-rose-600 dark:text-rose-300">
            {{ productPromotionPriceDisplay }}
          </span>
          <span v-else class="shrink-0 whitespace-nowrap theme-price-sm text-primary">
            {{ productPriceDisplay }}
          </span>
        </div>
        <!-- Actions -->
        <div class="mt-2.5 flex items-center gap-2.5">
          <Button v-if="requiresLogin" size="lg" class="flex-none rounded-xl font-bold" @click="$emit('goLogin')">
            {{ t('productDetail.loginToBuy') }}
          </Button>
          <template v-else>
            <Button variant="secondary" size="lg" class="flex-none rounded-xl font-bold" :disabled="!canPurchase" @click="$emit('addToCart')">
              {{ t('productDetail.addToCart') }}
            </Button>
            <Button size="lg" class="flex-none rounded-xl font-bold" :disabled="!canPurchase" @click="$emit('buyNow')">
              {{ t('productDetail.buyNow') }}
            </Button>
          </template>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { Button } from '@/components/ui/button'

const { t } = useI18n()

defineProps<{
  visible: boolean
  requiresLogin: boolean
  canPurchase: boolean
  showMemberPrice: boolean
  memberPriceDisplay: string
  showSkuPromotionPrice: boolean
  skuPromotionPriceDisplay: string
  showSkuPrice: boolean
  skuPriceDisplay: string
  showProductPromotionPrice: boolean
  productPromotionPriceDisplay: string
  productPriceDisplay: string
}>()

defineEmits<{
  addToCart: []
  buyNow: []
  goLogin: []
}>()
</script>
