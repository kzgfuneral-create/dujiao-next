/**
 * 买家订单统计载荷归一化。
 *
 * 背景：订单列表顶部“已完成/已交付”计数器曾恒显示 0。后端
 * GET /api/v1/orders/stats 返回 { status_code, msg, data: { total, by_status } }，
 * 但响应包装形态可能随网关/拦截器变化，一旦读不到 by_status 就会静默回落到 0。
 * 这里把多种可能的形态统一归一化，避免计数器再次无声失效。
 */

const NON_STATUS_KEYS = new Set(['total', 'status_code', 'msg', 'message', 'data'])

const hasByStatus = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && 'by_status' in (value as Record<string, unknown>)

export function normalizeOrderStatsPayload(response: any): Record<string, number> {
  const inner = response?.data?.data
  const outer = response?.data

  let payload: any
  if (hasByStatus(inner)) {
    payload = inner
  } else if (hasByStatus(outer)) {
    payload = outer
  } else if (inner && typeof inner === 'object') {
    // 内层是对象但没有 by_status：它本身就可能是 by_status 形态的统计。
    payload = inner
  } else {
    // 外层若只是包装壳（只含 data / status_code / msg 这类键），不是状态统计。
    payload = undefined
  }

  if (!payload || typeof payload !== 'object') return {}

  const byStatus = hasByStatus(payload) ? payload.by_status : payload
  if (!byStatus || typeof byStatus !== 'object') return {}

  const result: Record<string, number> = {}
  for (const [key, value] of Object.entries(byStatus as Record<string, unknown>)) {
    if (NON_STATUS_KEYS.has(key)) continue
    const num = Number(value)
    if (Number.isFinite(num)) result[key] = num
  }
  return result
}
