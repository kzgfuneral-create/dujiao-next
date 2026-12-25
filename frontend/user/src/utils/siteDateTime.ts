const SITE_TIMEZONE = 'Asia/Shanghai'

const localeTag = (locale?: string) => {
  const value = String(locale || '').trim()
  if (value === 'zh-TW' || value === 'zh-HK') return 'zh-TW'
  if (value.toLowerCase().startsWith('en')) return 'en-US'
  return 'zh-CN'
}

/** 按站点时区（Asia/Shanghai）和当前语言格式化时间，避免浏览器默认 UTC/英文格式。 */
export const formatSiteDateTime = (raw?: string | null, locale?: string) => {
  if (!raw) return '-'
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return String(raw)
  try {
    return new Intl.DateTimeFormat(localeTag(locale), {
      timeZone: SITE_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date)
  } catch {
    return date.toLocaleString(localeTag(locale))
  }
}
