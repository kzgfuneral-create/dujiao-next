/**
 * 前台分类名的 locale 兜底映射。
 *
 * 背景：后台分类「英国及欧洲」的 name 在部分部署里只有 slug（us-eu）或
 * 没有对应的多语言键，前台直接渲染就会把 slug 当成分类名显示出来
 * （首页「按地区选卡」、商品列表分组、/categories/us-eu 标题都是这种情况）。
 *
 * 这里只在「展示层」补齐可读名称，不改动分类、商品、库存或订单数据。
 * 仅当接口返回的名称本身不可用（空串或等于 slug）时才使用兜底文案，
 * 因此后台真的配置了名称时不会被覆盖。
 */

export type StorefrontLocale = 'zh-CN' | 'zh-TW' | 'en-US'

/** 需要兜底显示名的分类 slug → 三语文案。 */
const CATEGORY_DISPLAY_NAMES: Record<string, Record<StorefrontLocale, string>> = {
  'us-eu': {
    'zh-CN': '英国及欧洲',
    'zh-TW': '英國及歐洲',
    'en-US': 'UK & Europe',
  },
}

const SUPPORTED_LOCALES: StorefrontLocale[] = ['zh-CN', 'zh-TW', 'en-US']

/** 把任意 locale 输入收敛到受支持的三个语言。 */
export const normalizeStorefrontLocale = (locale: unknown): StorefrontLocale => {
  const raw = String(locale || '').trim()
  if (!raw) return 'zh-CN'
  // 归一化分隔符：zh_TW / zh-tw / ZH-TW 都要能识别
  const lower = raw.toLowerCase().replace(/[\s_]+/g, '-')
  if (lower.includes('zh-tw') || lower.includes('zh-hk') || lower.includes('hant')) return 'zh-TW'
  if (lower.includes('zh')) return 'zh-CN'
  if (lower.startsWith('en')) return 'en-US'
  return 'zh-CN'
}

/** 该 slug 是否需要兜底显示名。 */
export const hasCategoryDisplayName = (slug: unknown): boolean => {
  const key = String(slug || '').trim().toLowerCase()
  if (!key) return false
  return Object.prototype.hasOwnProperty.call(CATEGORY_DISPLAY_NAMES, key)
}

/** 取该 slug 在指定语言下的兜底显示名；没有兜底则返回空串。 */
export const getCategoryDisplayName = (slug: unknown, locale: unknown): string => {
  const key = String(slug || '').trim().toLowerCase()
  if (!key) return ''
  const entry = CATEGORY_DISPLAY_NAMES[key]
  if (!entry) return ''
  return entry[normalizeStorefrontLocale(locale)]
}

/**
 * 组合「接口名称 + locale 兜底」的最终展示名。
 *
 * @param slug     分类 slug（用于查兜底表）
 * @param rawName  接口返回的名称（可能是多语言对象，也可能是纯字符串）
 * @param locale   当前语言
 * @param localize 把多语言对象解析成当前语言文本的函数（通常是 getLocalizedText）
 */
export const resolveCategoryDisplayName = (
  slug: unknown,
  rawName: unknown,
  locale: unknown,
  localize: (value: unknown) => string,
): string => {
  const slugKey = String(slug || '').trim().toLowerCase()
  const fallback = getCategoryDisplayName(slugKey, locale)
  const resolved = typeof localize === 'function' ? String(localize(rawName) || '').trim() : ''
  // 接口名称可用就用接口的；只有空串、或干脆等于 slug 时才用兜底文案，
  // 避免把 us-eu 这类 slug 直接展示给用户。
  if (resolved && resolved.toLowerCase() !== slugKey) return resolved
  return fallback || resolved
}

export { CATEGORY_DISPLAY_NAMES, SUPPORTED_LOCALES }
