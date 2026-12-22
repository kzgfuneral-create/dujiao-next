<template>
  <section
    v-if="renewal"
    class="rounded-[22px] border border-primary/25 bg-primary/5 p-5 md:p-6"
    :aria-label="t('productInfo.renewalTitle')"
  >
    <h2 class="mb-2 text-[17px] font-bold tracking-tight md:text-[19px]">
      {{ renewal.title || t('productInfo.renewalTitle') }}
    </h2>
    <p v-if="renewal.body" class="text-[14px] leading-relaxed text-foreground">{{ renewal.body }}</p>
    <a
      v-if="renewal.url"
      :href="renewal.url"
      target="_blank"
      rel="noopener noreferrer"
      class="mt-3 inline-flex items-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-[13px] font-semibold text-background transition-opacity hover:opacity-85"
    >
      {{ t('productInfo.renewalAction') }}
      <ExternalLink class="h-3.5 w-3.5" aria-hidden="true" />
    </a>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { ExternalLink } from 'lucide-vue-next'
import type { ProductInfoRenewal } from '../../utils/productInfo'

defineProps<{
  /** product_info[locale].renewal */
  renewal: ProductInfoRenewal | null
}>()

const { t } = useI18n()
</script>
