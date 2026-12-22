<template>
  <div v-if="facets.length" class="space-y-3">
    <div
      v-for="facet in facets"
      :key="facet.slug"
      class="rounded-xl border bg-card p-3"
    >
      <div class="mb-2 flex items-center gap-2">
        <span class="h-4 w-1 flex-none rounded-full bg-primary" aria-hidden="true"></span>
        <h4 class="min-w-0 flex-1 truncate text-sm font-bold">{{ facetName(facet) }}</h4>
        <button
          v-if="hasSelection(facet.slug)"
          type="button"
          class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/10"
          @click="emit('clear', facet.slug)"
        >
          {{ t('products.facetsClearFacet') }}
        </button>
      </div>
      <div class="flex flex-col gap-0.5">
        <button
          v-for="value in facet.values"
          :key="value.slug"
          type="button"
          class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-primary"
          :class="isSelected(facet.slug, value.slug)
            ? 'bg-primary/10 font-semibold text-primary'
            : 'text-muted-foreground hover:bg-secondary hover:text-foreground'"
          :aria-pressed="isSelected(facet.slug, value.slug)"
          @click="emit('toggle', facet.slug, value.slug)"
        >
          <span class="min-w-0 flex-1 truncate">{{ valueName(value) }}</span>
          <span
            class="shrink-0 rounded-full bg-secondary px-1.5 text-[11px] font-semibold leading-[18px] tabular-nums text-muted-foreground"
          >{{ Number(value.product_count || 0) }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useLocalized } from '../../composables/useProduct'
import type { Facet, FacetSelection, FacetValue } from '../../utils/facets'

/**
 * 筛选维度分组（共享组件）——classic / atelier / vault 三套模板各自引入。
 * 组件只负责渲染与抛出事件，不直接改 URL；URL 同步由 useProductFacets 统一处理。
 */
const props = defineProps<{
  facets: Facet[]
  /** 维度 slug → 选中的取值 slug 列表 */
  selected: FacetSelection
}>()

const emit = defineEmits<{
  /** 切换某个取值（维度内多选 = OR） */
  toggle: [facetSlug: string, valueSlug: string]
  /** 清除某个维度下的全部选中项 */
  clear: [facetSlug: string]
}>()

const { t } = useI18n()
const { getLocalizedText } = useLocalized()

const facetName = (facet: Facet) => getLocalizedText(facet.name) || facet.slug
const valueName = (value: FacetValue) => getLocalizedText(value.name) || value.slug

const isSelected = (facetSlug: string, valueSlug: string) =>
  Boolean(props.selected?.[facetSlug]?.includes(valueSlug))

const hasSelection = (facetSlug: string) => Boolean(props.selected?.[facetSlug]?.length)
</script>
