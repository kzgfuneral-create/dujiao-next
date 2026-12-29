const STALE_REGION_REPLACEMENTS: Array<[RegExp, string]> = [
  [/香港、日本、韩国、泰国、美国与欧洲/g, '香港、英国及欧洲、美国'],
  [/香港、日本、韓國、泰國、美國與歐洲/g, '香港、英國及歐洲、美國'],
  [/Hong Kong, Japan, Korea, Thailand, the United States and Europe/g, 'Hong Kong, the UK & Europe, and the United States'],
]

const STALE_CLAIM_REPLACEMENTS: Array<[RegExp, string]> = [
  [/免实名注册，插卡即用，无需提供身份信息/g, '支持游客直接下单，无需先注册账号'],
  [/免實名註冊，插卡即用，無需提供身份信息/g, '支援訪客直接下單，無需先註冊帳號'],
  [/免实名注册、插卡即用/g, '支持游客下单'],
  [/免實名註冊、插卡即用/g, '支援訪客下單'],
  [/面向 Web3 与 AI 用户的全球流量卡 —— 免实名、可充值续费、支持 USDT 支付/g, '面向 Web3 与 AI 用户的流量卡 —— 香港、英国及欧洲、美国，可充值续费，支持 USDT 支付'],
  [/面向 Web3 與 AI 用戶的全球流量卡 —— 免實名、可儲值續費、支援 USDT 支付/g, '面向 Web3 與 AI 用戶的流量卡 —— 香港、英國及歐洲、美國，可儲值續費，支援 USDT 支付'],
  [/Global data SIMs for Web3 and AI users — no real-name registration, top-up & renewal, USDT accepted/g, 'Data SIMs for Web3 and AI users — Hong Kong, UK & Europe, and the United States; top-up & renewal, USDT accepted'],
  [/no real-name registration, plug and use/g, 'guest checkout available'],
  [/No real-name registration — plug and use, no identity documents required/g, 'Guest checkout available — no account required'],
  [/免实名；/g, ''],
  [/免實名；/g, ''],
  // 「免实名，插卡即用」「免實名，插卡即用」不在这里做无条件替换：
  // 无条件替换会让繁体页面先被替换成简体「收货后按说明启用」。
  // 交给下面的 PLUG_AND_USE_REPLACEMENTS 按 locale 处理。
  [/No real-name registration required; /g, ''],
  // 首页轮播副标题里的过时"免实名"表述（banner #1 的 subtitle_json）
  [/No real-name registration · /g, 'Guest checkout available · '],
  [/免实名 · /g, '支持游客下单 · '],
  [/免實名 · /g, '支援訪客下單 · '],
  [/No real-name registration; plug and use/g, 'Activate after delivery'],
]

const US_RENEWAL_REPLACEMENTS: Array<[RegExp, string]> = [
  [/同一商品下单时备注即可/g, '请在结算页选择实体卡或 eSIM'],
  [/同一商品下單時備註即可/g, '請在結算頁選擇實體卡或 eSIM'],
  [/note your choice when ordering/gi, 'choose Physical SIM or eSIM at checkout'],
  [/（续费约 [0-9]+ 美元\/月）/g, ''],
  [/（續費約 [0-9]+ 美元\/月）/g, ''],
  [/ \(renewal about \$[0-9]+\/month\)/gi, ''],
]

const HK_TW_EXTRA = [
  '<ul><li>可儲值續費，長期使用不換號</li><li>可隨時加購流量包</li></ul>',
  '<h3>適合誰</h3><p>需要香港原生號碼註冊海外社媒、使用 Google Gemini 等 AI 服務，或需要一張穩定長期保號的香港實體卡的用戶。</p>',
  '<h3>使用與注意事項</h3><ul>',
  '<li>收到後插入手機，打開「數據漫遊」即可使用</li>',
  '<li>如不需要香港本地服務，可暫不實名</li>',
  '<li>如無法上網，請檢查數據漫遊開關</li>',
  '<li>20GB 總量，有效期 365 天，用完即止，不自動續費</li>',
  '<li>非品質問題、已發貨或已啟用的卡不支援退換</li>',
  '<li>僅限合法用途，禁止用於詐騙、騷擾、批量註冊等行為</li>',
  '</ul>',
].join('')

/**
 * 人工交付表单的 options 在后端被强约束为 []string（不允许多语言对象），
 * 所以「卡片类型」这类选项只能存英文原文，中文结算页就会直接显示
 * "Physical SIM"。这里按当前语言给出展示用的显示名，
 * 提交给后端的值仍然是原始 option 字符串，不影响订单快照与校验。
 */
const MANUAL_OPTION_LABELS: Record<string, Record<string, string>> = {
  'Physical SIM': {
    'zh-CN': '实体卡',
    'zh-TW': '實體卡',
    'en-US': 'Physical SIM',
  },
  'eSIM': {
    'zh-CN': 'eSIM',
    'zh-TW': 'eSIM',
    'en-US': 'eSIM',
  },
}

const COMPRESSED_PRODUCT_IMAGES: Array<[string, string]> = [
  ['2a3f36ab-f670-4e16-ad01-f61fda99aed4', '/uploads/wl/products/cmhk-ai-sim.jpg'],
  ['f0b3cf2e-fe44-4d1b-a066-187936ce593c', '/uploads/wl/products/ctexcel-uk-europe.jpg'],
]

function applyReplacements(text: string, pairs: Array<[RegExp, string]>): string {
  let next = text
  for (const [pattern, replacement] of pairs) {
    next = next.replace(pattern, replacement)
  }
  return next
}

/**
 * 「插卡即用」是简体写法，繁体页面里出现同样要换成繁体文案。
 * 早期实现把它放在无条件替换表里，导致繁体商品详情里出现简体「收货后按说明启用」。
 */
const PLUG_AND_USE_REPLACEMENTS: Record<string, Array<[RegExp, string]>> = {
  'zh-CN': [
    [/免实名，插卡即用/g, '收货后按说明启用'],
    [/免實名，插卡即用/g, '收货后按说明启用'],
    [/插卡即用/g, '收货后按说明启用'],
  ],
  'zh-TW': [
    [/免实名，插卡即用/g, '收貨後按說明啟用'],
    [/免實名，插卡即用/g, '收貨後按說明啟用'],
    [/插卡即用/g, '收貨後按說明啟用'],
  ],
  'en-US': [
    [/免实名，插卡即用/g, 'Activate after delivery'],
    [/免實名，插卡即用/g, 'Activate after delivery'],
    [/插卡即用/g, 'Activate after delivery'],
  ],
}

function isTraditionalLocale(locale: string): boolean {
  const value = String(locale || '').toLowerCase()
  return value.includes('zh-tw') || value.includes('zh-hk') || value.includes('hant')
}

export function sanitizeStorefrontCopy(text: string, locale?: string): string {
  if (!text) return ''
  let next = applyReplacements(applyReplacements(text, STALE_REGION_REPLACEMENTS), STALE_CLAIM_REPLACEMENTS)
  // 「插卡即用」的替换结果要跟随当前语言：繁体必须输出「收貨後按說明啟用」。
  // 未传 locale 时按简体处理（保持旧行为），避免影响既有调用方。
  const key = !locale
    ? 'zh-CN'
    : isTraditionalLocale(locale)
      ? 'zh-TW'
      : String(locale).toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN'
  const pairs = PLUG_AND_USE_REPLACEMENTS[key]
  if (pairs) next = applyReplacements(next, pairs)
  return next
}

/**
 * rewriteProductCopy 用于改写「以纯文本方式渲染」的文案（例如商品描述）。
 *
 * 这里绝对不能追加 HTML 片段：描述在模板里是 `{{ ... }}` 文本插值，
 * 追加的 `<ul><li>` 会被 Vue 转义成字面量，页面上就出现「把 HTML 标签
 * 当文字显示」的问题。需要补 HTML 块的地方见 rewriteProductContent。
 */
export function rewriteProductCopy(slug: string, locale: string, text: string): string {
  if (!text) return ''
  let next = sanitizeStorefrontCopy(text, locale)
  if (slug === 'tmobile-us-sim') {
    next = applyReplacements(next, US_RENEWAL_REPLACEMENTS)
  }
  if (slug === 'cmhk-ai-sim' && (locale === 'zh-TW' || locale.startsWith('zh-TW'))) {
    next = next.replace(/可充值續費/g, '可儲值續費')
  }
  return next
}

/**
 * rewriteProductContent 用于改写「以 HTML 方式渲染」的详情正文（v-html）。
 *
 * 与 rewriteProductCopy 分开，是为了让 HK_TW_EXTRA 这类 HTML 补全块
 * 只进入 content，不会混进按纯文本渲染的 description。
 */
export function rewriteProductContent(slug: string, locale: string, text: string): string {
  if (!text) return ''
  let next = rewriteProductCopy(slug, locale, text)
  if (slug === 'cmhk-ai-sim' && (locale === 'zh-TW' || locale.startsWith('zh-TW'))) {
    if (!next.includes('適合誰') && !next.includes('适合谁')) {
      next += HK_TW_EXTRA
    }
  }
  return next
}

export function rewriteLocalizedMap(
  raw: unknown,
  rewriter: (locale: string, text: string) => string,
): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const source = raw as Record<string, unknown>
  const next: Record<string, unknown> = { ...source }
  for (const [locale, value] of Object.entries(source)) {
    if (typeof value === 'string') {
      next[locale] = rewriter(locale, value)
    }
  }
  return next
}

export function compressProductImageUrl(url: string): string {
  const src = String(url || '')
  for (const [needle, replacement] of COMPRESSED_PRODUCT_IMAGES) {
    if (src.includes(needle)) return replacement
  }
  return src
}

export function hkTraditionalDetailAlreadyComplete(html: string): boolean {
  return html.includes('適合誰') || html.includes('适合谁')
}

export function applyStorefrontProductCopy<T extends Record<string, any> | null>(product: T): T {
  if (!product) return product
  const slug = String(product.slug || '')
  return {
    ...product,
    description: rewriteLocalizedMap(product.description, (locale, text) => rewriteProductCopy(slug, locale, text)),
    content: rewriteLocalizedMap(product.content, (locale, text) => rewriteProductContent(slug, locale, text)),
  }
}

/**
 * resolveManualOptionLabel 返回人工交付表单选项在当前语言下的展示文案。
 * 未登记的选项原样返回，避免影响后台自定义的其他选项。
 */
export function resolveManualOptionLabel(option: string, locale?: string): string {
  const raw = String(option || '')
  if (!raw) return ''
  const labels = MANUAL_OPTION_LABELS[raw]
  if (!labels) return raw
  const key = isTraditionalLocale(locale || '')
    ? 'zh-TW'
    : String(locale || '').toLowerCase().startsWith('en')
      ? 'en-US'
      : 'zh-CN'
  return labels[key] || raw
}
