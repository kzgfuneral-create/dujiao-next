<template>
  <div v-if="hasContent" class="space-y-2">
    <!-- 类目面包屑：从根类目到当前类目，除当前级外均可点击回到对应分类页 -->
    <nav v-if="breadcrumb.length" class="flex flex-wrap items-center gap-1 text-[13px] text-muted-foreground" aria-label="category">
      <template v-for="(node, index) in breadcrumb" :key="node.id">
        <ChevronRight v-if="index > 0" class="h-3 w-3 shrink-0 opacity-50" aria-hidden="true" />
        <RouterLink
          v-if="node.slug && index < breadcrumb.length - 1"
          class="transition-colors hover:text-foreground"
          :to="{ name: 'category-products', params: { slug: node.slug } }"
        >
          {{ localizedName(node.name) }}
        </RouterLink>
        <span v-else class="font-medium text-foreground">{{ localizedName(node.name) }}</span>
      </template>
    </nav>

    <!-- 筛选维度取值：展示该商品命中的可筛选属性 -->
    <ul v-if="facetGroups.length" class="flex flex-wrap items-center gap-1.5">
      <li v-for="group in facetGroups" :key="group.slug" class="flex items-center gap-1.5">
        <span class="text-[12px] text-muted-foreground">{{ localizedName(group.name) }}</span>
        <span
          v-for="value in group.values"
          :key="value.slug"
          class="inline-flex items-center rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[12px] font-medium text-foreground"
        >
          {{ localizedName(value.name) }}
        </span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { ChevronRight } from 'lucide-vue-next'
import { useLocalized } from '../../composables/useProduct'

type LocalizedName = Record<string, string> | undefined

interface PathNode {
  id: number
  slug: string
  name: LocalizedName
}

interface FacetValue {
  slug: string
  name?: LocalizedName
}

interface FacetGroup {
  slug: string
  name?: LocalizedName
  values: FacetValue[]
}

const props = defineProps<{
  /** 商品所属类目的面包屑链（根→当前） */
  categoryPath?: PathNode[]
  /** 商品命中的筛选维度取值 */
  facets?: FacetGroup[]
}>()

const { getLocalizedText } = useLocalized()

const breadcrumb = computed<PathNode[]>(() => props.categoryPath ?? [])

const facetGroups = computed<FacetGroup[]>(() => {
  const groups = props.facets ?? []
  return groups
    .map((group) => ({
      ...group,
      values: (group.values ?? []).filter((value) => Boolean(localizedName(value.name))),
    }))
    .filter((group) => group.values.length > 0)
})

const hasContent = computed(() => breadcrumb.value.length > 0 || facetGroups.value.length > 0)

function localizedName(name?: LocalizedName): string {
  if (!name) return ''
  return getLocalizedText(name)
}
</script>
