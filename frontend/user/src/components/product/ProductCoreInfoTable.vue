<template>
  <section
    v-if="attributes.length"
    class="rounded-[22px] border bg-card p-5 md:p-6"
    :aria-label="t('productInfo.coreInfoTitle')"
  >
    <h2 class="mb-3 text-[17px] font-bold tracking-tight md:text-[19px]">
      {{ t('productInfo.coreInfoTitle') }}
    </h2>
    <div class="overflow-hidden rounded-xl border">
      <div
        v-for="(row, index) in attributes"
        :key="index"
        class="flex flex-col gap-0.5 border-b px-3.5 py-2.5 last:border-b-0 sm:flex-row sm:items-center sm:gap-4"
        :class="index % 2 === 1 ? 'bg-secondary/40' : ''"
      >
        <span class="shrink-0 text-[13px] font-semibold text-muted-foreground sm:w-40">{{ row.label }}</span>
        <span class="min-w-0 break-words text-[14px] text-foreground">{{ row.value }}</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ProductInfoAttribute } from '../../utils/productInfo'

defineProps<{
  /** product_info[locale].attributes */
  attributes: ProductInfoAttribute[]
}>()

const { t } = useI18n()
</script>
