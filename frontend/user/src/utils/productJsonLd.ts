/**
 * Product JSON-LD（结构化数据）去重检测。
 *
 * 预渲染生成的静态 HTML 在 #app 内已经带了一份 Product 的 JSON-LD
 *（给不执行 JS 的抓取器看），Vue 挂载后页面级 useHead 若再注入一份，
 * 最终页面里会出现两份重复的 Product 结构化数据。
 *
 * 这里只做检测，绝不删除或篡改预渲染的那一份。
 */

/** 页面级注入的 Product JSON-LD 的 key（unhead 会渲染成 data-hid 属性） */
export const PRODUCT_JSON_LD_KEY = 'product-detail-jsonld'

/** 递归判断 JSON-LD 数据里是否包含 @type: Product（支持数组、@graph、多个 @type） */
export const jsonLdContainsProduct = (data: unknown): boolean => {
  if (Array.isArray(data)) {
    return data.some((item) => jsonLdContainsProduct(item))
  }
  if (!data || typeof data !== 'object') return false
  const record = data as Record<string, unknown>
  const type = record['@type']
  if (typeof type === 'string' && type.split(/[\s,]+/).includes('Product')) return true
  if (Array.isArray(type) && type.some((item) => typeof item === 'string' && item.split(/[\s,]+/).includes('Product'))) {
    return true
  }
  if (record['@graph'] && jsonLdContainsProduct(record['@graph'])) return true
  return false
}

/**
 * 检测 DOM 中是否已存在 Product 的 JSON-LD。
 *
 * - 跳过本模块自己注入的那份（带 data-hid 标记），避免自我误判。
 * - 优先 JSON.parse 后判断；解析失败时退化为文本包含判断，
 *   预渲染 HTML 结构变化也不会崩。
 */
export const hasExistingProductJsonLd = (doc?: Document | null): boolean => {
  const target = doc ?? (typeof document === 'undefined' ? null : document)
  if (!target) return false
  const scripts = target.querySelectorAll('script[type="application/ld+json"]')
  for (const element of Array.from(scripts)) {
    if (element.getAttribute('data-hid') === PRODUCT_JSON_LD_KEY) continue
    const raw = (element.textContent || '').trim()
    if (!raw) continue
    try {
      if (jsonLdContainsProduct(JSON.parse(raw))) return true
    } catch {
      if (/"@type"\s*:\s*"[^"]*\bProduct\b/.test(raw)) return true
    }
  }
  return false
}
