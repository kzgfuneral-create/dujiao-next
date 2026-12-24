import { describe, expect, it, beforeEach, vi } from 'vitest'
import {
    currentStoreLocale,
    isBepusdtCheckout,
    resolveBepusdtLang,
    toBepusdtLang,
    withBepusdtLang,
} from '../src/utils/paymentCheckoutLang'

function stubLocalStorage(entries: Record<string, string>) {
    const store: Record<string, string> = { ...entries }
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => (k in store ? store[k] : null),
        setItem: (k: string, v: string) => { store[k] = v },
        removeItem: (k: string) => { delete store[k] },
        clear: () => { for (const k of Object.keys(store)) delete store[k] },
    })
    return store
}

describe('toBepusdtLang', () => {
    it('把商店 locale 映射成收银台语言码', () => {
        expect(toBepusdtLang('zh-CN')).toBe('zh')
        expect(toBepusdtLang('zh-TW')).toBe('zh')
        expect(toBepusdtLang('en-US')).toBe('en')
    })

    it('未识别的 locale 回退英文', () => {
        expect(toBepusdtLang('ja-JP')).toBe('en')
        expect(toBepusdtLang('')).toBe('en')
    })
})

describe('isBepusdtCheckout', () => {
    it('识别收银台域名', () => {
        expect(isBepusdtCheckout('https://pay.0xsim.shop/pay/checkout/abc')).toBe(true)
    })

    it('拒绝其它支付网关与非 http 链接', () => {
        expect(isBepusdtCheckout('https://pay.example.com/checkout/abc')).toBe(false)
        expect(isBepusdtCheckout('https://0xsim.shop.evil.com/pay/checkout/abc')).toBe(false)
        expect(isBepusdtCheckout('not a url')).toBe(false)
    })
})

describe('withBepusdtLang', () => {
    beforeEach(() => {
        vi.stubGlobal('window', { location: { origin: 'https://0xsim.shop' } })
    })

    it('给收银台链接追加 lang 参数', () => {
        const url = withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc', 'zh-CN')
        expect(url).toContain('lang=zh')
    })

    it('繁体回退简体 zh（BEpusdt 无繁体语言包）', () => {
        const url = withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc', 'zh-TW')
        expect(url).toContain('lang=zh')
        expect(url).not.toContain('zh-Hant')
    })

    it('英文映射为 en', () => {
        expect(withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc', 'en-US')).toContain('lang=en')
    })

    it('覆盖已存在的 lang 参数，保证跟随商店而不是浏览器', () => {
        const url = withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc?lang=en', 'zh-CN')
        expect(url).toContain('lang=zh')
        expect(url).not.toContain('lang=en')
    })

    it('保留原有查询参数', () => {
        const url = withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc?foo=bar', 'en-US')
        expect(url).toContain('foo=bar')
        expect(url).toContain('lang=en')
    })

    it('非收银台链接原样返回，不污染其它网关', () => {
        const src = 'https://pay.example.com/checkout/abc?x=1'
        expect(withBepusdtLang(src, 'en-US')).toBe(src)
    })

    it('空链接原样返回', () => {
        expect(withBepusdtLang('', 'en-US')).toBe('')
    })
})

describe('currentStoreLocale', () => {
    beforeEach(() => {
        vi.stubGlobal('navigator', { language: 'zh-CN' })
    })

    it('优先读 localStorage 里的商店语言', () => {
        stubLocalStorage({ locale: 'zh-TW' })
        expect(currentStoreLocale()).toBe('zh-TW')
    })

    it('localStorage 没有时用浏览器语言', () => {
        stubLocalStorage({})
        expect(currentStoreLocale()).toBe('zh-CN')
    })

    it('浏览器语言是繁体时返回 zh-TW', () => {
        stubLocalStorage({})
        vi.stubGlobal('navigator', { language: 'zh-HK' })
        expect(currentStoreLocale()).toBe('zh-TW')
    })

    it('无法识别时回退简体', () => {
        stubLocalStorage({})
        vi.stubGlobal('navigator', { language: 'fr-FR' })
        expect(currentStoreLocale()).toBe('zh-CN')
    })
})

describe('resolveBepusdtLang', () => {
    it('繁体标记归一化为 zh（BEpusdt 无繁体包，按站长要求回退简体）', () => {
        expect(resolveBepusdtLang('zh-TW')).toBe('zh')
        expect(resolveBepusdtLang('zh-HK')).toBe('zh')
        expect(resolveBepusdtLang('tw')).toBe('zh')
        expect(resolveBepusdtLang('zh-Hant')).toBe('zh')
    })

    it('简体与英文归一化', () => {
        expect(resolveBepusdtLang('zh-CN')).toBe('zh')
        expect(resolveBepusdtLang('zh')).toBe('zh')
        expect(resolveBepusdtLang('en-US')).toBe('en')
    })

    it('空值回退中文', () => {
        expect(resolveBepusdtLang('')).toBe('zh')
        expect(resolveBepusdtLang(null)).toBe('zh')
    })
})
