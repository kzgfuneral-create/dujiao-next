<template>
  <section
    v-if="tariffs.length || keepNumber"
    class="rounded-[22px] border bg-card p-5 md:p-6"
    :aria-label="t('productInfo.tariffsTitle')"
  >
    <h2 class="mb-3 text-[17px] font-bold tracking-tight md:text-[19px]">
      {{ t('productInfo.tariffsTitle') }}
    </h2>

    <div v-if="tariffs.length" class="overflow-x-auto">
      <table class="w-full border-collapse text-left text-[14px]">
        <thead>
          <tr class="border-b text-[13px] text-muted-foreground">
            <th class="py-2 pr-3 font-semibold">{{ t('productInfo.tariffService') }}</th>
            <th class="py-2 pr-3 font-semibold">{{ t('productInfo.tariffCharge') }}</th>
            <th class="py-2 font-semibold">{{ t('productInfo.tariffNote') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in tariffs" :key="index" class="border-b last:border-b-0">
            <td class="py-2 pr-3 align-top text-foreground">{{ row.service }}</td>
            <td class="py-2 pr-3 align-top text-foreground">{{ row.charge }}</td>
            <td class="py-2 align-top text-muted-foreground">{{ row.note }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="keepNumber" class="mt-4 rounded-2xl border border-warning/35 bg-warning/10 px-4 py-3">
      <h3 class="mb-1 text-[13px] font-bold text-warning">{{ t('productInfo.keepNumberTitle') }}</h3>
      <p class="text-[14px] leading-relaxed text-foreground">{{ keepNumber }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ProductInfoTariff } from '../../utils/productInfo'

defineProps<{
  /** product_info[locale].tariffs */
  tariffs: ProductInfoTariff[]
  /** product_info[locale].keep_number */
  keepNumber?: string
}>()

const { t } = useI18n()
</script>
