/**
 * 支付收银台语言参数。
 *
 * BEpusdt 收银台的 detectLanguage() 优先级为：
 *   URL ?lang=  >  localStorage['bepusdt-cashier-lang']  >  navigator.language
 *
 * 它实际发布的语言包只有 zh.json / en.json（zh-Hant.json 实测 404），
 * 与商店的 zh-CN / zh-TW / en-US 不是同一套，因此需要显式映射。
 *
 * 简体  -> zh        （BEpusdt 完整语言包）
 * 繁体  -> zh        （BEpusdt 无繁体包，按站长拍板回退简体；不改其自带语言包）
 * 英文  -> en        （BEpusdt 英文包）
 *
 * 外部支付网关（含 dujiaopay 等不识别 ?lang= 的网关）不能被污染，
 * 因此只对已知支持该参数的收银台域名追加。
 */

/** BEpusdt 实际提供语言包的语言码 */
const BEPLUSDT_LANGS = ['zh', 'en'] as const

/** 商店 locale -> BEpusdt 语言码 */
const LOCALE_TO_BEPUSDT_LANG: Record<string, string> = {
    'zh-CN': 'zh',
    // 繁体：BEpusdt 没有繁体语言包，统一回退简体（不修改其自带语言包）
    'zh-TW': 'zh',
    'en-US': 'en',
}

/** 商店支持的 locale */
const SUPPORTED_STORE_LOCALES = ['zh-CN', 'zh-TW', 'en-US'] as const

/**
 * 归一化 URL 上的 locale 参数（?lang= / ?locale=）。
 * 支付页必须跟随"商店语言"，而不是浏览器语言：
 * 用户在结算页切换到英文后跳到支付页，如果只按 navigator.language 判断，
 * 页面会退回中文，这里把入口传下来的语言归一化成商店 locale。
 */
export function normalizeStoreLocale(raw: string | null | undefined): string | null {
    const value = String(raw || '').trim()
    if (value === '') return null
    if ((SUPPORTED_STORE_LOCALES as readonly string[]).includes(value)) return value
    const lower = value.toLowerCase()
    if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh_cn' || lower === 'zh-hans') return 'zh-CN'
    if (lower === 'zh-tw' || lower === 'zh_tw' || lower === 'zh-hant' || lower === 'zh-hk' || lower === 'zh-mo') return 'zh-TW'
    if (lower === 'en' || lower === 'en-us' || lower === 'en_us') return 'en-US'
    if (lower.startsWith('zh')) return /tw|hk|hant/i.test(lower) ? 'zh-TW' : 'zh-CN'
    if (lower.startsWith('en')) return 'en-US'
    return null
}

/**
 * 给站内 /pay 路由追加当前商店语言。
 *
 * 支付页必须跟随"商店语言"而不是浏览器语言：
 * 用户在结算页切到英文后进入支付页，如果支付页只按 navigator.language 判断，
 * 就会退回中文。这里把当前 locale 显式带到支付页。
 */
export function withStoreLocaleQuery(path: string, locale?: string | null): string {
    const base = String(path || '')
    if (base === '') return base
    const resolved = normalizeStoreLocale(locale) || currentStoreLocale()
    const separator = base.includes('?') ? '&' : '?'
    return `${base}${separator}lang=${encodeURIComponent(resolved)}`
}

/**
 * 当前生效的商店语言（与 i18n 的 detectLocale 保持一致，但更宽松：
 * 读取不到时按浏览器语言推断，失败则回退简体）。
 */
export function currentStoreLocale(): string {
    try {
        const saved = localStorage.getItem('locale')
        if (saved && saved in LOCALE_TO_BEPUSDT_LANG) return saved
    } catch {
        // localStorage 不可用（隐私模式等）时继续走浏览器语言推断
    }

    const browserLang = navigator.language || ''
    if (browserLang in LOCALE_TO_BEPUSDT_LANG) return browserLang
    if (browserLang.toLowerCase().startsWith('zh')) {
        return /tw|hk|hant/i.test(browserLang) ? 'zh-TW' : 'zh-CN'
    }
    if (browserLang.toLowerCase().startsWith('en')) return 'en-US'
    return 'zh-CN'
}

/** 商店 locale -> BEpusdt 语言码（未识别的 locale 回退英文） */
export function toBepusdtLang(locale: string): string {
    return LOCALE_TO_BEPUSDT_LANG[locale] || 'en'
}

/**
 * 判断收银台链接是否属于 BEpusdt。
 * 只有 BEpusdt 会读取 ?lang=，其它网关（dujiaopay / okpay 等）追加该参数没有意义，
 * 且可能污染对方的路由或签名校验，所以按域名白名单精确匹配。
 */
export function isBepusdtCheckout(url: string): boolean {
    try {
        const parsed = new URL(url, 'https://0xsim.shop')
        const host = parsed.hostname.toLowerCase()
        return host === 'pay.0xsim.shop' || host.endsWith('.0xsim.shop')
    } catch {
        return false
    }
}

/**
 * 给 BEpusdt 收银台链接追加语言参数。
 * 已存在的 ?lang= 会被覆盖为当前商店语言，保证跟随商店而非浏览器。
 */
export function withBepusdtLang(url: string, locale?: string): string {
    if (!url || !isBepusdtCheckout(url)) return url
    try {
        const parsed = new URL(url, 'https://0xsim.shop')
        const lang = toBepusdtLang(locale || currentStoreLocale())
        parsed.searchParams.set('lang', lang)
        return parsed.toString()
    } catch {
        return url
    }
}

/**
 * 收银台 URL 本身只有 BEpusdt trade_id；商户号是网关侧 DJP，不能靠改前缀还原商店 DJ 单号。
 * 从商店跳转时把真实商店订单号写进 shop_order_no，供 pay.js 展示。
 */
export function withBepusdtShopOrder(url: string, orderNo?: string): string {
    const shopOrderNo = String(orderNo || '').trim()
    if (!url || !shopOrderNo || !isBepusdtCheckout(url)) return url
    try {
        const parsed = new URL(url, 'https://0xsim.shop')
        parsed.searchParams.set('shop_order_no', shopOrderNo)
        return parsed.toString()
    } catch {
        return url
    }
}

/**
 * 供收银台页面（pay.js）使用的语言码。
 * 与 BEpusdt 的 normalizeLanguage 语义保持一致：所有 zh-* 归 zh，
 * 繁体因无对应语言包同样归 zh。
 */
export function resolveBepusdtLang(raw: string | null | undefined): string {
    const value = String(raw || '').toLowerCase()
    if (!value) return 'zh'
    if (value === 'tw' || value === 'hk' || value === 'mo') return 'zh'
    if (value.indexOf('zh-') === 0) return 'zh'
    if (value.indexOf('en') === 0) return 'en'
    if (value.indexOf('zh') === 0 || value.indexOf('cn') === 0) return 'zh'
    const matched = BEPLUSDT_LANGS.find((lang) => value.indexOf(lang) === 0)
    return matched || 'zh'
}
