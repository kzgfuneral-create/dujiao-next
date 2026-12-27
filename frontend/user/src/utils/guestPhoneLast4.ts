// 游客查单 / 支付鉴权使用「订单号 + 手机号后四位」。
// 字段键与后端 guestPhoneFieldKeys 保持一致，live 商品要求 receiver_phone。
export const GUEST_PHONE_FIELD_KEYS = [
  'receiver_phone',
  'contact_phone',
  'phone',
  'mobile',
  'telephone',
  'tel',
] as const

const last4FromValue = (raw: unknown): string => {
  if (typeof raw !== 'string' && typeof raw !== 'number') return ''
  const digits = String(raw).replace(/[^0-9]/g, '')
  return digits.length >= 4 ? digits.slice(-4) : ''
}

// 从人工交付表单数据推导手机号后四位。
// 直接扫表单值，不依赖 cart / buy-now 计算出的商品列表：下单成功后会清空购物车，
// 那时商品列表已经空了，但表单值在清空前仍然可用。
export const deriveGuestPhoneLast4 = (
  formData: Record<string, Record<string, unknown>> | null | undefined,
): string => {
  if (!formData) return ''
  for (const values of Object.values(formData)) {
    if (!values || typeof values !== 'object') continue
    for (const key of GUEST_PHONE_FIELD_KEYS) {
      const last4 = last4FromValue(values[key])
      if (last4) return last4
    }
  }
  return ''
}
