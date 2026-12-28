// eSIM 不需要收货地址：用户在手工下单表单里选了 eSIM 时，收货地址字段不再必填。
//
// 判定口径：表单里任意「卡片类型」字段（card_type / sim_type / delivery_type / card_form）
// 的当前值命中 eSIM 关键词即视为电子卡。
//
// 这里只放纯函数，方便单测覆盖；composable 侧通过 isManualFieldRequired 调用。

export const ESIM_FIELD_KEYS = ['card_type', 'sim_type', 'delivery_type', 'card_form'] as const

export const ESIM_KEYWORDS = ['esim', 'e-sim', '电子卡', '電子卡', '虚拟卡', '虛擬卡'] as const

export const ESIM_ADDRESS_EXEMPT_FIELD_KEYS = ['shipping_address', 'address', 'shipping_addr'] as const

// 单个值是否命中 eSIM 关键词（大小写不敏感）。
export const isEsimValue = (value: unknown): boolean => {
  if (value == null) return false
  const text = String(value).trim().toLowerCase()
  if (!text) return false
  return ESIM_KEYWORDS.some((keyword) => text.includes(keyword.toLowerCase()))
}

// 某个商品的表单当前值里是否选了 eSIM。
export const isEsimManualForm = (values: Record<string, unknown> | undefined | null): boolean => {
  if (!values) return false
  for (const key of ESIM_FIELD_KEYS) {
    const raw = values[key]
    if (Array.isArray(raw)) {
      if (raw.some((item) => isEsimValue(item))) return true
    } else if (isEsimValue(raw)) {
      return true
    }
  }
  return false
}

// 该收货地址字段是否在当前选择下豁免必填。
export const isEsimAddressExemptField = (fieldKey: string): boolean =>
  ESIM_ADDRESS_EXEMPT_FIELD_KEYS.includes(fieldKey as (typeof ESIM_ADDRESS_EXEMPT_FIELD_KEYS)[number])

// 该字段在当前选择下是否仍然必填。
// eSIM 时豁免收货地址；其他字段一律按 schema 的 required 走。
export const isManualFieldRequired = (
  field: { key: string; required: boolean },
  values: Record<string, unknown> | undefined | null,
): boolean => {
  if (!field.required) return false
  if (!isEsimAddressExemptField(field.key)) return true
  return !isEsimManualForm(values)
}
