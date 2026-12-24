/**
 * 支付收银台语言参数。
 *
 * BEpusdt 收银台的 detectLanguage() 优先级为：
 *   URL ?lang=  >  localStorage['bepusdt-cashier-lang']  >  navigator.language
 *
 * 它认识的语言码是 zh / zh-Hant / en / ru / vi / tr / ja / ko，
 * 与商店的 zh-CN / zh-TW / en-US 不是同一套，因此需要显式映射。
 *
 * 简体  -> zh        （BEpusdt 完整语言包）
 * 繁体  -> zh-Hant   （BEpusdt 自带繁体包；个别缺失 key 由其内部回退到简体 zh）
 * 英文  -> en        （BEpusdt 英文包）
 *
 * 外部支付网关（含 dujiaopay 等不识别 ?lang= 的网关）不能被污染，
 * 因此只对已知支持该参数的收银台域名追加。
 */

/** BEpusdt 支持的语言码 */
const BEPLUSDT_LANGS = ['zh', 'zh-Hant', 'en', 'ru', 'vi', 'tr', 'ja', 'ko'] as const

/** 商店 locale -> BEpusdt 语言码 */
const LOCALE_TO_BEPUSDT_LANG: Record<string, string> = {
    'zh-CN': 'zh',
    'zh-TW': 'zh-Hant',
    'en-US': 'en',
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
        const parsed = new URL(url, window.location.origin)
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
        const parsed = new URL(url, window.location.origin)
        const lang = toBepusdtLang(locale || currentStoreLocale())
        parsed.searchParams.set('lang', lang)
        return parsed.toString()
    } catch {
        return url
    }
}

/**
 * 供收银台页面（pay.js）使用的语言码。
 * 与 BEpusdt 的 normalizeLanguage 语义保持一致：zh-* 归 zh，繁体归 zh-Hant。
 */
export function resolveBepusdtLang(raw: string | null | undefined): string {
    const value = String(raw || '').toLowerCase()
    if (!value) return 'zh'
    if (value === 'tw' || value === 'hk' || value === 'mo') return 'zh-Hant'
    if (
        value.indexOf('zh-tw') === 0 ||
        value.indexOf('zh-hk') === 0 ||
        value.indexOf('zh-mo') === 0 ||
        value.indexOf('zh-hant') === 0
    ) {
        return 'zh-Hant'
    }
    if (value.indexOf('en') === 0) return 'en'
    if (value.indexOf('zh') === 0 || value.indexOf('cn') === 0) return 'zh'
    const matched = BEPLUSDT_LANGS.find((lang) => value.indexOf(lang) === 0)
    return matched || 'zh'
}
