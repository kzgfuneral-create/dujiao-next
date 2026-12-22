/**
 * 商品信息（product_info）解析工具。
 *
 * 后端契约 §2.4：products.product_info_json 是**多语言对象**，
 * 每个语言下是一个对象：
 *   { "zh-CN": { attributes: [...], packages: [...], tariffs: [...], keep_number, renewal, notice } }
 * 取值方式 = product_info[当前 locale]，取不到回落 zh-CN。
 */

export interface ProductInfoAttribute {
    label?: string
    value?: string
}

export interface ProductInfoPackage {
    sku_code?: string
    title?: string
    data?: string
    validity?: string
    region?: string
    note?: string
}

export interface ProductInfoTariff {
    service?: string
    charge?: string
    note?: string
}

export interface ProductInfoRenewal {
    title?: string
    url?: string
    body?: string
}

export interface ProductInfoLocale {
    attributes: ProductInfoAttribute[]
    packages: ProductInfoPackage[]
    tariffs: ProductInfoTariff[]
    keep_number: string
    renewal: ProductInfoRenewal | null
    notice: string
}

const FALLBACK_LOCALE = 'zh-CN'

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

const asText = (value: unknown): string => {
    if (value === null || value === undefined) return ''
    if (typeof value === 'string') return value
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
    return ''
}

const normalizeAttributes = (value: unknown): ProductInfoAttribute[] =>
    asArray<Record<string, unknown>>(value)
        .map((row) => ({
            label: asText(row?.label),
            value: asText(row?.value),
        }))
        .filter((row) => row.label || row.value)

const normalizePackages = (value: unknown): ProductInfoPackage[] =>
    asArray<Record<string, unknown>>(value)
        .map((row) => ({
            sku_code: asText(row?.sku_code),
            title: asText(row?.title),
            data: asText(row?.data),
            validity: asText(row?.validity),
            region: asText(row?.region),
            note: asText(row?.note),
        }))
        .filter((row) => Boolean(row.sku_code || row.title))

const normalizeTariffs = (value: unknown): ProductInfoTariff[] =>
    asArray<Record<string, unknown>>(value)
        .map((row) => ({
            service: asText(row?.service),
            charge: asText(row?.charge),
            note: asText(row?.note),
        }))
        .filter((row) => row.service || row.charge || row.note)

const normalizeRenewal = (value: unknown): ProductInfoRenewal | null => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const row = value as Record<string, unknown>
    const renewal: ProductInfoRenewal = {
        title: asText(row.title),
        url: asText(row.url),
        body: asText(row.body),
    }
    if (!renewal.title && !renewal.url && !renewal.body) return null
    return renewal
}

/** 空结构（商品没有配 product_info 时返回） */
export const emptyProductInfo = (): ProductInfoLocale => ({
    attributes: [],
    packages: [],
    tariffs: [],
    keep_number: '',
    renewal: null,
    notice: '',
})

/**
 * 从多语言 product_info 里取出当前语言的结构化数据。
 * 回落顺序：当前 locale → zh-CN → 第一个可用语言 → 空结构。
 */
export const resolveProductInfo = (productInfo: unknown, locale?: string): ProductInfoLocale => {
    if (!productInfo || typeof productInfo !== 'object' || Array.isArray(productInfo)) {
        return emptyProductInfo()
    }
    const bag = productInfo as Record<string, unknown>
    const candidates = [locale, FALLBACK_LOCALE].filter((item): item is string => Boolean(item))
    const pick = (): unknown => {
        for (const key2 of candidates) {
            const value = bag[key2]
            if (value && typeof value === 'object' && !Array.isArray(value)) return value
        }
        for (const key2 of Object.keys(bag)) {
            const value = bag[key2]
            if (value && typeof value === 'object' && !Array.isArray(value)) return value
        }
        return undefined
    }
    const localized = pick()
    if (!localized) return emptyProductInfo()
    const data = localized as Record<string, unknown>
    return {
        attributes: normalizeAttributes(data.attributes),
        packages: normalizePackages(data.packages),
        tariffs: normalizeTariffs(data.tariffs),
        keep_number: asText(data.keep_number),
        renewal: normalizeRenewal(data.renewal),
        notice: asText(data.notice),
    }
}

/** 商品详情接口返回的 product_info 字段是否含有任何可用内容 */
export const hasProductInfoContent = (info: ProductInfoLocale): boolean =>
    info.attributes.length > 0 ||
    info.packages.length > 0 ||
    info.tariffs.length > 0 ||
    Boolean(info.keep_number) ||
    Boolean(info.renewal) ||
    Boolean(info.notice)
