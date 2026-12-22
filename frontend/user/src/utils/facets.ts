/**
 * 筛选维度（facets）的纯函数工具：URL 解析 / 序列化 / 选中态切换。
 *
 * 与后端契约 §3.2 对齐：query 形如 `?facets=type:roaming,region:us`，
 * 同一维度内 OR、不同维度间 AND，非法条目忽略（不报错）。
 *
 * 这层不依赖 Vue / 路由，便于单元测试，也让三套模板共用同一套口径。
 */

export interface FacetValue {
    id?: number
    slug: string
    name?: Record<string, string>
    sort_order?: number
    product_count?: number
}

export interface Facet {
    id?: number
    slug: string
    name?: Record<string, string>
    icon?: string
    sort_order?: number
    values: FacetValue[]
}

/** 维度 slug → 该维度下选中的取值 slug 列表 */
export type FacetSelection = Record<string, string[]>

/** 从 query 值（string | string[] | undefined）读出原始 facets 字符串 */
export const readFacetsQuery = (raw: unknown): string => {
    if (Array.isArray(raw)) {
        return String(raw[0] ?? '').trim()
    }
    if (raw === undefined || raw === null) return ''
    return String(raw).trim()
}

/** 解析 `type:roaming,region:us` → { type: ['roaming'], region: ['us'] }；非法条目忽略 */
export const parseFacetsQuery = (raw: unknown): FacetSelection => {
    const text = readFacetsQuery(raw)
    const selection: FacetSelection = {}
    if (!text) return selection
    for (const chunk of text.split(',')) {
        const item = chunk.trim()
        if (!item) continue
        const sep = item.indexOf(':')
        if (sep <= 0) continue
        const facetSlug = item.slice(0, sep).trim()
        const valueSlug = item.slice(sep + 1).trim()
        if (!facetSlug || !valueSlug) continue
        const list = selection[facetSlug] ?? []
        if (!list.includes(valueSlug)) list.push(valueSlug)
        selection[facetSlug] = list
    }
    return selection
}

/** 序列化选中态回 query 字符串（空选中 → 空串） */
export const serializeFacetsQuery = (selection: FacetSelection): string => {
    const parts: string[] = []
    for (const facetSlug of Object.keys(selection)) {
        const values = selection[facetSlug]
        if (!Array.isArray(values)) continue
        for (const valueSlug of values) {
            if (!facetSlug || !valueSlug) continue
            parts.push(`${facetSlug}:${valueSlug}`)
        }
    }
    return parts.join(',')
}

/** 切换某个取值（选中 → 取消，取消 → 选中），返回新的选中态 */
export const toggleFacetValue = (selection: FacetSelection, facetSlug: string, valueSlug: string): FacetSelection => {
    if (!facetSlug || !valueSlug) return selection
    const next: FacetSelection = {}
    for (const key of Object.keys(selection)) {
        next[key] = [...(selection[key] ?? [])]
    }
    const list = next[facetSlug] ?? []
    const index = list.indexOf(valueSlug)
    if (index >= 0) {
        list.splice(index, 1)
    } else {
        list.push(valueSlug)
    }
    if (list.length) {
        next[facetSlug] = list
    } else {
        delete next[facetSlug]
    }
    return next
}

/** 清除某个维度下的全部选中项 */
export const clearFacetValues = (selection: FacetSelection, facetSlug: string): FacetSelection => {
    if (!facetSlug || !(facetSlug in selection)) return selection
    const next: FacetSelection = {}
    for (const key of Object.keys(selection)) {
        if (key === facetSlug) continue
        next[key] = [...(selection[key] ?? [])]
    }
    return next
}

/** 某个取值是否已选中 */
export const isFacetValueSelected = (selection: FacetSelection, facetSlug: string, valueSlug: string): boolean =>
    Boolean(selection[facetSlug]?.includes(valueSlug))

/** 选中的取值总数（用于「已选 N 项」这类提示） */
export const countSelectedFacetValues = (selection: FacetSelection): number =>
    Object.keys(selection).reduce((total, key) => total + (selection[key]?.length ?? 0), 0)
