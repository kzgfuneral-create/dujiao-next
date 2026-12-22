<template>
  <section
    v-if="notice"
    class="rounded-[22px] border border-destructive/35 bg-destructive/10 p-5 md:p-6"
    :aria-label="t('productInfo.noticeTitle')"
  >
    <h2 class="mb-2 flex items-center gap-2 text-[17px] font-bold tracking-tight text-destructive md:text-[19px]">
      <AlertTriangle class="h-5 w-5 shrink-0" aria-hidden="true" />
      {{ t('productInfo.noticeTitle') }}
    </h2>
    <p class="whitespace-pre-line text-[14px] leading-relaxed text-foreground">{{ notice }}</p>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { AlertTriangle } from 'lucide-vue-next'

defineProps<{
  /** product_info[locale].notice */
  notice?: string
}>()

const { t } = useI18n()
</script>
