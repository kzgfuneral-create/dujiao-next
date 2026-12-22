/**
 * create-and-pay 响应里的支付失败原因处理。
 *
 * 后端「先建单后支付」：余额支付被拒时订单已经创建（pending_payment），
 * 失败原因写在响应体的 `payment_error` 字段，而 HTTP 状态码与 body 里的
 * `status_code` 仍然是 200/0。成功分支根本不带这个字段。
 *
 * 因此判定规则只能是「字段存在且非空 ⇒ 失败」，
 * 不能靠 order_no / order_paid 之类的字段去推断 ——
 * 失败分支同样带 order_no，两者对前端而言形状完全一致。
 */

/** 从 create-and-pay 响应体中取出支付失败原因；没有则返回空串。 */
export function extractPaymentError(data: unknown): string {
  if (!data || typeof data !== 'object') return ''
  const raw = (data as { payment_error?: unknown }).payment_error
  if (typeof raw !== 'string') return ''
  return raw.trim()
}

/**
 * 已知后端错误文案 → i18n key。
 * 命中不了就回落到通用文案 + 原始 message，避免把后端英文直接甩给用户。
 */
export const PAYMENT_ERROR_I18N_RULES: Array<{ pattern: RegExp; key: string }> = [
  // 余额支付资格不足（普通用户没有 active 分销档案）
  // 后端原文：wallet balance payment not allowed for this user
  { pattern: /wallet[^"']*balance[^"']*payment[^"']*not[^"']*allowed|wallet[^"']*payment[^"']*not[^"']*allowed/i, key: 'checkout.errors.balanceNotAllowed' },
  // 余额不足以覆盖订单总额
  // 后端原文：wallet insufficient balance
  { pattern: /insufficient[^"']*balance|balance[^"']*insufficient/i, key: 'checkout.errors.balanceInsufficient' },
  // 支付方式无效 / 未选支付渠道
  // 后端原文：payment invalid / payment failed
  { pattern: /payment[^"']*invalid|payment[^"']*failed/i, key: 'checkout.errors.paymentInvalid' },
]

/** 命中规则则返回 i18n key，否则返回 null（调用方走通用文案）。 */
export function matchPaymentErrorKey(message: string): string | null {
  const text = message.trim()
  if (!text) return null
  for (const rule of PAYMENT_ERROR_I18N_RULES) {
    if (rule.pattern.test(text)) return rule.key
  }
  return null
}

export type CreateAndPayOutcome =
  | { kind: 'failed'; i18nKey: string }
  | { kind: 'redirect'; orderNo: string }

/**
 * 判定 create-and-pay 响应的后续动作。
 *
 * 失败分支：订单已创建（pending_payment），但支付没成功 → 必须停在结算页显示错误，
 *           **不能**跳转支付页（那会让用户看到一个永远付不掉的支付单）。
 * 成功分支：带上订单号跳支付页。
 * 响应既没有失败原因也没有订单号 → 按提交失败处理（不跳转）。
 */
export function resolveCreateAndPayOutcome(data: unknown): CreateAndPayOutcome {
  const paymentError = extractPaymentError(data)
  if (paymentError) {
    return { kind: 'failed', i18nKey: matchPaymentErrorKey(paymentError) ?? 'checkout.errors.paymentFailed' }
  }

  const orderNo = (data as { order_no?: unknown } | null)?.order_no
  if (typeof orderNo === 'string' && orderNo.trim()) {
    return { kind: 'redirect', orderNo: orderNo.trim() }
  }

  return { kind: 'failed', i18nKey: 'checkout.errors.submitFailed' }
}
