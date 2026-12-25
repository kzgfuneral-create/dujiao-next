import test from 'node:test'
import assert from 'node:assert/strict'

// 轻量 DOM 桩：本模块只用到 window.location.origin / navigator.language / localStorage
// Node 24 的 globalThis.navigator / globalThis.window 是只读 getter，必须用 defineProperty 覆盖
function stubGlobal(key: string, value: unknown) {
    Object.defineProperty(globalThis, key, {
        value,
        configurable: true,
        writable: true,
    })
}

function restoreGlobal(key: string, previous: unknown) {
    if (previous === undefined) {
        delete (globalThis as Record<string, unknown>)[key]
    } else {
        stubGlobal(key, previous)
    }
}

function stubLocalStorage(entries: Record<string, string>) {
    const store: Record<string, string> = { ...entries }
    stubGlobal('localStorage', {
        getItem: (k: string) => (k in store ? store[k] : null),
        setItem: (k: string, v: string) => { store[k] = v },
        removeItem: (k: string) => { delete store[k] },
        clear: () => { for (const k of Object.keys(store)) delete store[k] },
    })
    return store
}

// 被测模块在 import 时就会读取这些全局量，所以必须在 import 之前打桩
const prevWindow = (globalThis as Record<string, unknown>).window
const prevNavigator = (globalThis as Record<string, unknown>).navigator
const prevLocalStorage = (globalThis as Record<string, unknown>).localStorage

stubGlobal('window', { location: { origin: 'https://0xsim.shop' } })
stubGlobal('navigator', { language: 'zh-CN' })
stubLocalStorage({})

const {
    currentStoreLocale,
    isBepusdtCheckout,
    resolveBepusdtLang,
    toBepusdtLang,
    withBepusdtLang,
    withBepusdtShopOrder,
} = await import('../src/utils/paymentCheckoutLang.ts')

test.afterEach(() => {
    stubGlobal('window', prevWindow)
    stubGlobal('navigator', prevNavigator)
    stubGlobal('localStorage', prevLocalStorage)
})

test('toBepusdtLang 把商店 locale 映射成收银台语言码', () => {
    assert.equal(toBepusdtLang('zh-CN'), 'zh')
    assert.equal(toBepusdtLang('zh-TW'), 'zh')
    assert.equal(toBepusdtLang('en-US'), 'en')
})

test('toBepusdtLang 对未识别的 locale 回退英文', () => {
    assert.equal(toBepusdtLang('ja-JP'), 'en')
    assert.equal(toBepusdtLang(''), 'en')
})

test('isBepusdtCheckout 识别收银台域名', () => {
    assert.equal(isBepusdtCheckout('https://pay.0xsim.shop/pay/checkout/abc'), true)
})

test('isBepusdtCheckout 拒绝其它支付网关与非 http 链接', () => {
    assert.equal(isBepusdtCheckout('https://pay.example.com/checkout/abc'), false)
    assert.equal(isBepusdtCheckout('https://0xsim.shop.evil.com/pay/checkout/abc'), false)
    assert.equal(isBepusdtCheckout('not a url'), false)
})

test('withBepusdtLang 给收银台链接追加 lang 参数', () => {
    const url = withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc', 'zh-CN')
    assert.ok(url.includes('lang=zh'))
})

test('withBepusdtLang 让繁体回退简体 zh（BEpusdt 无繁体语言包）', () => {
    const url = withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc', 'zh-TW')
    assert.ok(url.includes('lang=zh'))
    assert.ok(!url.includes('zh-Hant'))
})

test('withBepusdtLang 把英文映射为 en', () => {
    assert.ok(withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc', 'en-US').includes('lang=en'))
})

test('withBepusdtLang 覆盖已存在的 lang 参数，保证跟随商店而不是浏览器', () => {
    const url = withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc?lang=en', 'zh-CN')
    assert.ok(url.includes('lang=zh'))
    assert.ok(!url.includes('lang=en'))
})

test('withBepusdtLang 保留原有查询参数', () => {
    const url = withBepusdtLang('https://pay.0xsim.shop/pay/checkout/abc?foo=bar', 'en-US')
    assert.ok(url.includes('foo=bar'))
    assert.ok(url.includes('lang=en'))
})

test('withBepusdtLang 对非收银台链接原样返回，不污染其它网关', () => {
    const src = 'https://pay.example.com/checkout/abc?x=1'
    assert.equal(withBepusdtLang(src, 'en-US'), src)
})

test('withBepusdtLang 对空链接原样返回', () => {
    assert.equal(withBepusdtLang('', 'en-US'), '')
})

test('withBepusdtShopOrder 把商店 DJ 单号写入收银台链接', () => {
    const url = withBepusdtShopOrder('https://pay.0xsim.shop/pay/checkout/trade-1?lang=zh', 'DJ20261225001')
    assert.ok(url.includes('shop_order_no=DJ20261225001'))
    assert.ok(url.includes('lang=zh'))
})

test('withBepusdtShopOrder 不把 DJP 网关号当成商店单号去改写', () => {
    const url = withBepusdtShopOrder('https://pay.0xsim.shop/pay/checkout/trade-1', 'DJP999')
    assert.ok(url.includes('shop_order_no=DJP999'))
    assert.equal(url.includes('shop_order_no=DJ999'), false)
})

test('currentStoreLocale 优先读 localStorage 里的商店语言', () => {
    stubLocalStorage({ locale: 'zh-TW' })
    assert.equal(currentStoreLocale(), 'zh-TW')
})

test('currentStoreLocale 在 localStorage 没有时用浏览器语言', () => {
    stubLocalStorage({})
    stubGlobal('navigator', { language: 'zh-CN' })
    assert.equal(currentStoreLocale(), 'zh-CN')
})

test('currentStoreLocale 在浏览器语言是繁体时返回 zh-TW', () => {
    stubLocalStorage({})
    stubGlobal('navigator', { language: 'zh-HK' })
    assert.equal(currentStoreLocale(), 'zh-TW')
})

test('currentStoreLocale 无法识别时回退简体', () => {
    stubLocalStorage({})
    stubGlobal('navigator', { language: 'fr-FR' })
    assert.equal(currentStoreLocale(), 'zh-CN')
})

test('resolveBepusdtLang 把繁体标记归一化为 zh（BEpusdt 无繁体包，按站长要求回退简体）', () => {
    assert.equal(resolveBepusdtLang('zh-TW'), 'zh')
    assert.equal(resolveBepusdtLang('zh-HK'), 'zh')
    assert.equal(resolveBepusdtLang('tw'), 'zh')
    assert.equal(resolveBepusdtLang('zh-Hant'), 'zh')
})

test('resolveBepusdtLang 归一化简体与英文', () => {
    assert.equal(resolveBepusdtLang('zh-CN'), 'zh')
    assert.equal(resolveBepusdtLang('zh'), 'zh')
    assert.equal(resolveBepusdtLang('en-US'), 'en')
})

test('resolveBepusdtLang 对空值回退中文', () => {
    assert.equal(resolveBepusdtLang(''), 'zh')
    assert.equal(resolveBepusdtLang(null), 'zh')
})
