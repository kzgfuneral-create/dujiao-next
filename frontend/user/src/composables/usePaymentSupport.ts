import { computed } from 'vue'
import { useAppStore } from '../stores/app'

/**
 * 支付页客服入口（item 20）
 *
 * 背景：站点主题脚本注入的 Telegram 浮钮在 cart/checkout/payment 三个页面被 CSS 隐藏，
 * 导致支付页右上角只剩下一个「点了没反应」的灰色帮助图标；页脚客服链接又依赖后台
 * `contact.support_url`，未配置时整页没有任何可用客服入口。
 *
 * 这里统一从站点配置里取客服联系方式，优先级：
 *   1. contact.support_url（后台配置的在线客服页）
 *   2. contact.telegram
 *   3. contact.whatsapp
 *   4. contact.email（mailto）
 * 三套模板共用同一份逻辑，保证入口只有一处、行为一致。
 */
export interface PaymentSupportEntry {
  /** 可点击的地址（mailto: 也算） */
  href: string
  /** 展示来源类型，用于挑选本地化文案 */
  kind: 'support' | 'telegram' | 'whatsapp' | 'email'
  /** 是否需要在新标签页打开（mailto 不用） */
  external: boolean
}

export function usePaymentSupport() {
  const appStore = useAppStore()

  const entry = computed<PaymentSupportEntry | null>(() => {
    const raw = appStore.config?.contact
    const c = (raw && typeof raw === 'object' ? raw : {}) as {
      telegram?: string
      whatsapp?: string
      email?: string
      support_url?: string
    }

    const supportUrl = String(c.support_url || '').trim()
    if (supportUrl) {
      return {
        href: supportUrl,
        kind: 'support',
        // 只有 https 才在新标签打开；http 同窗口打开，mailto 由浏览器接管
        external: supportUrl.startsWith('https://')
      }
    }
    const telegram = String(c.telegram || '').trim()
    if (telegram) {
      return { href: telegram, kind: 'telegram', external: true }
    }
    const whatsapp = String(c.whatsapp || '').trim()
    if (whatsapp) {
      return { href: whatsapp, kind: 'whatsapp', external: true }
    }
    const email = String(c.email || '').trim()
    if (email) {
      return { href: `mailto:${email}`, kind: 'email', external: false }
    }
    return null
  })

  /** 客服入口展示文案（按来源挑选，避免直接显示裸 URL） */
  const entryLabel = computed(() => {
    switch (entry.value?.kind) {
      case 'telegram':
        return 'Telegram'
      case 'whatsapp':
        return 'WhatsApp'
      case 'email':
        return 'Email'
      default:
        return ''
    }
  })

  return { entry, entryLabel }
}
