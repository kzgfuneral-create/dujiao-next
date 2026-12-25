import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { facetAPI } from '../api'
import {
    clearFacetValues,
    countSelectedFacetValues,
    isFacetValueSelected,
    parseFacetsQuery,
    readFacetsQuery,
    serializeFacetsQuery,
    toggleFacetValue,
    type Facet,
    type FacetSelection,
} from '../utils/facets'

export interface UseProductFacetsOptions {
    /**
     * 选中态变化后的回调（可选）。
     * 默认不用传：商品列表的重载由 useProductList 监听 URL query.facets 统一触发，
     * 避免同一次切换发两次请求。
     */
    onSelectionChange?: () => void
}

/**
 * 筛选维度（facets）共享 composable —— classic / atelier / vault 三套模板共用。
 *
 * 状态口径：**URL query `facets` 是唯一事实来源**（形如 `type:roaming,region:us`），
 * 这样刷新、分享、浏览器前进后退都能还原；与现有 `category_id` / `search` 并存不互清。
 *
 * 组件侧只需要：
 *   const { facets, selection, toggleValue, clearFacet, clearAll, selectedCount } = useProductFacets({ onSelectionChange })
 */
export function useProductFacets(options: UseProductFacetsOptions = {}) {
    const route = useRoute()
    const router = useRouter()

    const facets = ref<Facet[]>([])
    const loading = ref(false)
    const selection = ref<FacetSelection>({})

    /** 当前 URL 上的 facets 字符串（请求商品列表时直接用它） */
    const facetsQuery = computed(() => readFacetsQuery(route.query.facets))

    const selectedCount = computed(() => countSelectedFacetValues(selection.value))

    const loadFacets = async () => {
        loading.value = true
        try {
            const response = await facetAPI.list()
            const data = response?.data?.data
            const rows = Array.isArray(data?.facets) ? data.facets : Array.isArray(data) ? data : []
            facets.value = rows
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
                            // 只过滤展示：product_count 为 0 的取值说明当前没有已上架商品挂在这个取值下，
                            // 展示出来点进去必然是空结果，反而让用户以为筛选坏了。不改任何后端数据。
                            .filter((value: any) => value.product_count > 0)
                        : [],
                }))
        } catch (error) {
            // 维度接口不可用时不影响既有分类/搜索筛选，静默降级为空列表
            console.error('Failed to load facets:', error)
            facets.value = []
        } finally {
            loading.value = false
        }
    }

    /** 把选中态写入 URL（保留其它 query，如 category/q/page） */
    const writeSelection = (next: FacetSelection) => {
        const serialized = serializeFacetsQuery(next)
        const query: Record<string, string> = { ...(route.query as Record<string, string>) }
        if (serialized) {
            query.facets = serialized
        } else {
            delete query.facets
        }
        router.replace({ query }).catch(() => {})
    }

    const toggleValue = (facetSlug: string, valueSlug: string) => {
        const next = toggleFacetValue(selection.value, facetSlug, valueSlug)
        selection.value = next
        writeSelection(next)
        options.onSelectionChange?.()
    }

    const clearFacet = (facetSlug: string) => {
        const next = clearFacetValues(selection.value, facetSlug)
        if (next === selection.value) return
        selection.value = next
        writeSelection(next)
        options.onSelectionChange?.()
    }

    const clearAll = () => {
        if (selectedCount.value === 0) return
        selection.value = {}
        writeSelection({})
        options.onSelectionChange?.()
    }

    const isSelected = (facetSlug: string, valueSlug: string) =>
        isFacetValueSelected(selection.value, facetSlug, valueSlug)

    // URL 变化（首次进入 / 刷新 / 分享 / 后退前进）时同步选中态
    watch(
        () => route.query.facets,
        (raw) => {
            selection.value = parseFacetsQuery(raw)
        },
        { immediate: true },
    )

    return {
        facets,
        loading,
        selection,
        facetsQuery,
        selectedCount,
        loadFacets,
        toggleValue,
        clearFacet,
        clearAll,
        isSelected,
    }
}
