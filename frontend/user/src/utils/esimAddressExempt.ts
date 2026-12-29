// 本站只卖实体 SIM 卡：结算页不再提供电子卡选项，
// 所以收货地址字段一律必填，不再存在「选了电子卡就豁免地址」的分叉。
//
// 这里只放纯函数，方便单测覆盖；composable 侧通过 isManualFieldRequired 调用。

export const ESIM_ADDRESS_EXEMPT_FIELD_KEYS = ['shipping_address', 'address', 'shipping_addr'] as const

// 该字段在当前选择下是否仍然必填。
// 实体卡路线下所有字段一律按 schema 的 required 走。
export const isManualFieldRequired = (
  field: { key: string; required: boolean },
  _values?: Record<string, unknown> | undefined | null,
): boolean => {
  return field.required
}
