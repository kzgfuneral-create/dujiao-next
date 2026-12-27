import i18n from '@/i18n'

export const toRFC3339 = (raw?: string) => {
  if (!raw) return undefined
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return undefined
  return date.toISOString()
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/**
 * 后台统一的中文日期时间格式：`YYYY-MM-DD HH:mm`（东八区）。
 *
 * 之前用 `Intl.DateTimeFormat('zh-CN')`，实际输出是 `2026/12/27 12:30`（斜杠分隔），
 * 而且分隔符随浏览器/ICU 版本浮动，不是稳定的中文日期格式。
 * 这里改成手动拼装，保证任何环境下都输出 `2026-12-27 12:30`。
 */
export const formatDate = (raw?: string) => {
  if (!raw) return ''
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date)
    const get = (type: string) => parts.find((p) => p.type === type)?.value || ''
    const y = get('year')
    const mo = get('month')
    const d = get('day')
    // Intl 在午夜会输出 24 点，需要归一到 00
    let h = Number(get('hour')) % 24
    const mi = get('minute')
    if (!y || !mo || !d || !mi) return raw
    return `${y}-${mo}-${d} ${pad2(h)}:${mi}`
  } catch {
    return raw
  }
}

export const formatMoney = (amount?: string | number, currency?: string) => {
  if (amount === null || amount === undefined || amount === '') return '-'
  if (!currency) return String(amount)
  return `${amount} ${currency}`
}

export const hasPositiveAmount = (amount?: string | number) => {
  if (amount === null || amount === undefined || amount === '') return false
  const value = Number(amount)
  return !Number.isNaN(value) && value > 0
}

const resolveI18nLocale = () => {
  const globalLocale = (i18n.global.locale as any)?.value || i18n.global.locale || ''
  return String(globalLocale || '').trim()
}

const buildLocaleCandidates = () => {
  const normalized = resolveI18nLocale().replace('_', '-')
  const lower = normalized.toLowerCase()
  if (!lower) return [] as string[]

  const list = new Set<string>([normalized])
  if (lower.startsWith('zh-cn') || lower === 'zh') {
    list.add('zh-CN')
    list.add('zh')
  }
  if (lower.startsWith('zh-tw') || lower.startsWith('zh-hk') || lower.startsWith('zh-mo')) {
    list.add('zh-TW')
  }
  if (lower.startsWith('en')) {
    list.add('en-US')
    list.add('en')
  }

  return Array.from(list)
}

export const getLocalizedText = (jsonData: any) => {
  if (!jsonData) return ''
  if (typeof jsonData === 'string') return jsonData

  const source = jsonData as Record<string, unknown>
  const localeCandidates = buildLocaleCandidates()
  for (const key of localeCandidates) {
    const val = source[key]
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val)
    }
  }

  return String(source['zh-CN'] || source['zh-TW'] || source['en-US'] || Object.values(source)[0] || '')
}
