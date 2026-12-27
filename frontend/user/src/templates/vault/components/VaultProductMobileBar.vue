<template>
  <Transition
    enter-active-class="transition duration-300 ease-out"
    enter-from-class="translate-y-full opacity-0"
    enter-to-class="translate-y-0 opacity-100"
    leave-active-class="transition duration-200 ease-in"
    leave-from-class="translate-y-0 opacity-100"
    leave-to-class="translate-y-full opacity-0"
  >
    <div
      v-if="visible"
      ref="barRef"
      class="theme-safe-bottom fixed bottom-0 left-0 right-0 z-40 border-t bg-card/95 shadow-[var(--shadow)] backdrop-blur-xl lg:hidden"
    >
      <div class="px-4 py-3">
        <!-- 价格：窄屏下两个按钮会挤压价格区，导致金额被截断（如 198 CNY 显示成 1...）。
             因此价格独占一行（shrink-0 且不截断），按钮另起一行。 -->
        <div class="flex flex-wrap items-baseline gap-x-2">
          <span v-if="showMemberPrice" class="shrink-0 text-xl font-extrabold tabular-nums text-[color:var(--gold-strong)]">{{ memberPriceDisplay }}</span>
          <span v-else-if="showSkuPromotionPrice" class="shrink-0 text-xl font-extrabold tabular-nums text-primary">{{ skuPromotionPriceDisplay }}</span>
          <span v-else-if="showSkuPrice" class="shrink-0 text-xl font-extrabold tabular-nums text-primary">{{ skuPriceDisplay }}</span>
          <span v-else-if="showProductPromotionPrice" class="shrink-0 text-xl font-extrabold tabular-nums text-primary">{{ productPromotionPriceDisplay }}</span>
          <span v-else class="shrink-0 text-xl font-extrabold tabular-nums text-primary">{{ productPriceDisplay }}</span>
        </div>
        <div class="mt-2.5 flex items-center gap-2.5">
          <!-- 操作 -->
          <Button v-if="requiresLogin" size="lg" class="flex-none rounded-full font-bold" @click="$emit('goLogin')">{{ t('productDetail.loginToBuy') }}</Button>
          <template v-else>
            <Button variant="outline" size="lg" class="flex-none rounded-full font-bold" :disabled="!canPurchase" @click="$emit('addToCart')">
              <ShoppingCart /> {{ t('productDetail.addToCart') }}
            </Button>
            <Button size="lg" class="flex-none rounded-full font-bold" :disabled="!canPurchase" @click="$emit('buyNow')">
              <Zap /> {{ t('productDetail.buyNow') }}
            </Button>
          </template>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ShoppingCart, Zap } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'

const { t } = useI18n()

const barRef = ref<HTMLElement | null>(null)

// 把购买条的实际高度写进 --ox-buy-bar-h，供页脚/页面留白使用。
// 购买条是两行（价格行 + 按钮行），高度不是固定值，量出来最准。
const publishHeight = async () => {
  await nextTick()
  const el = barRef.value
  if (!el) return
  const h = Math.round(el.getBoundingClientRect().height)
  if (h > 0) document.documentElement.style.setProperty('--ox-buy-bar-h', `${h}px`)
}

onMounted(publishHeight)
watch(() => barRef.value, publishHeight)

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
