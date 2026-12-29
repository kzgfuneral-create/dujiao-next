import test from 'node:test'
import assert from 'node:assert/strict'

// 未支付订单的后端会预置 online_paid_amount = 订单总额（此时尚未收到任何付款），
// 因此「有值」不能作为「已付款」的判据。前端统一以 paid_at 为准。
// 这里复刻生产判定口径（useOrderDisplayHelpers.showPaidBreakdown / showPaidAmount）。
function showPaidBreakdown(order: any): boolean {
  const paidAt = order?.paid_at
  if (paidAt === null || paidAt === undefined) return false
  return String(paidAt).trim() !== ''
}

const CANCELLED_UNPAID = {
  order_no: 'DJ20261228081424396104',
  status: 'canceled',
  total_amount: '198.00',
  // 后端在创建订单时预置，订单从未付款
  online_paid_amount: '198.00',
  wallet_paid_amount: '0.00',
  paid_at: null,
}

const DELIVERED_PAID = {
  order_no: 'DJ20261218061640248329',
  status: 'delivered',
  total_amount: '198.00',
  online_paid_amount: '198.00',
  wallet_paid_amount: '0.00',
  paid_at: '2026-12-18 08:16:40',
}

test('unpaid or canceled-unpaid order hides the paid breakdown rows', () => {
  assert.equal(showPaidBreakdown(CANCELLED_UNPAID), false)
})

test('paid order still shows the paid breakdown rows', () => {
  assert.equal(showPaidBreakdown(DELIVERED_PAID), true)
})

test('empty paid_at is treated as unpaid', () => {
  assert.equal(showPaidBreakdown({ ...CANCELLED_UNPAID, paid_at: '' }), false)
  assert.equal(showPaidBreakdown({ ...CANCELLED_UNPAID, paid_at: '   ' }), false)
  assert.equal(showPaidBreakdown({ ...CANCELLED_UNPAID, paid_at: undefined }), false)
})

test('missing paid_at is treated as unpaid', () => {
  const withoutPaidAt: any = { ...CANCELLED_UNPAID }
  delete withoutPaidAt.paid_at
  assert.equal(showPaidBreakdown(withoutPaidAt), false)
})
