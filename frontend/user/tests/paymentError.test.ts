import test from 'node:test'
import assert from 'node:assert/strict'

import {
  extractPaymentError,
  matchPaymentErrorKey,
  resolveCreateAndPayOutcome,
} from '../src/utils/paymentError.ts'

test('extractPaymentError reads the backend failure reason', () => {
  // 后端失败分支：order_no 与 payment_error 同时存在
  assert.equal(
    extractPaymentError({
      order: { id: 1 },
      order_no: 'DJ20261222073308202549',
      payment_error: 'wallet balance payment not allowed for this user',
    }),
    'wallet balance payment not allowed for this user',
  )
})

test('extractPaymentError returns empty for the success shape', () => {
  // 成功分支根本不带 payment_error 字段
  assert.equal(
    extractPaymentError({
      order: { id: 1 },
      order_no: 'DJ20261222073308202549',
      order_paid: true,
      payment_id: 12,
    }),
    '',
  )
})

test('extractPaymentError ignores empty and non-string values', () => {
  assert.equal(extractPaymentError({ payment_error: '' }), '')
  assert.equal(extractPaymentError({ payment_error: '   ' }), '')
  assert.equal(extractPaymentError({ payment_error: null }), '')
  assert.equal(extractPaymentError({ payment_error: 123 }), '')
  assert.equal(extractPaymentError({}), '')
  assert.equal(extractPaymentError(null), '')
  assert.equal(extractPaymentError(undefined), '')
})

test('matchPaymentErrorKey maps known backend messages to i18n keys', () => {
  assert.equal(
    matchPaymentErrorKey('wallet balance payment not allowed for this user'),
    'checkout.errors.balanceNotAllowed',
  )
  assert.equal(
    matchPaymentErrorKey('wallet insufficient balance'),
    'checkout.errors.balanceInsufficient',
  )
  assert.equal(
    matchPaymentErrorKey('payment invalid'),
    'checkout.errors.paymentInvalid',
  )
})

test('matchPaymentErrorKey returns null for unknown messages', () => {
  assert.equal(matchPaymentErrorKey('some unrelated failure'), null)
  assert.equal(matchPaymentErrorKey(''), null)
})

test('extractPaymentError keeps the failure distinguishable from success', () => {
  // 失败与成功对前端而言 order_no 形状完全一致，
  // 唯一可靠的判据就是 payment_error 是否存在且非空。
  const failure = { order_no: 'DJ1', payment_error: 'boom' }
  const success = { order_no: 'DJ1' }
  assert.notEqual(extractPaymentError(failure), extractPaymentError(success))
})

test('resolveCreateAndPayOutcome keeps the user on checkout when payment fails', () => {
  // 失败分支同样带 order_no（订单已创建），唯一判据是 payment_error。
  const outcome = resolveCreateAndPayOutcome({
    order: { id: 1 },
    order_no: 'DJ20261222173043888229',
    payment_error: 'wallet insufficient balance',
  })
  assert.equal(outcome.kind, 'failed')
  assert.equal(outcome.kind === 'failed' && outcome.i18nKey, 'checkout.errors.balanceInsufficient')
})

test('resolveCreateAndPayOutcome never redirects on a payment failure', () => {
  // 回归点：曾经用 order_no 推断成功，导致支付失败仍跳到支付页。
  const failure = resolveCreateAndPayOutcome({
    order_no: 'DJ1',
    payment_error: 'wallet balance payment not allowed for this user',
  })
  assert.equal(failure.kind, 'failed')
  assert.notEqual(failure.kind, 'redirect')
})

test('resolveCreateAndPayOutcome maps known failures to their i18n keys', () => {
  const notAllowed = resolveCreateAndPayOutcome({
    order_no: 'DJ1',
    payment_error: 'wallet balance payment not allowed for this user',
  })
  assert.equal(notAllowed.kind === 'failed' && notAllowed.i18nKey, 'checkout.errors.balanceNotAllowed')

  const invalid = resolveCreateAndPayOutcome({
    order_no: 'DJ1',
    payment_error: 'payment invalid',
  })
  assert.equal(invalid.kind === 'failed' && invalid.i18nKey, 'checkout.errors.paymentInvalid')
})

test('resolveCreateAndPayOutcome falls back to a generic message for unknown failures', () => {
  // 未知后端文案不能直接甩给用户，也不能当成成功跳转。
  const outcome = resolveCreateAndPayOutcome({
    order_no: 'DJ1',
    payment_error: 'some unexpected upstream failure',
  })
  assert.equal(outcome.kind, 'failed')
  assert.equal(outcome.kind === 'failed' && outcome.i18nKey, 'checkout.errors.paymentFailed')
})

test('resolveCreateAndPayOutcome redirects on success', () => {
  const outcome = resolveCreateAndPayOutcome({
    order: { id: 1 },
    order_no: 'DJ20261222173043888229',
    order_paid: true,
    payment_id: 12,
  })
  assert.equal(outcome.kind, 'redirect')
  assert.equal(outcome.kind === 'redirect' && outcome.orderNo, 'DJ20261222173043888229')
})

test('resolveCreateAndPayOutcome treats a response without order_no as a failure', () => {
  const outcome = resolveCreateAndPayOutcome({ order: { id: 1 } })
  assert.equal(outcome.kind, 'failed')
  assert.equal(outcome.kind === 'failed' && outcome.i18nKey, 'checkout.errors.submitFailed')
})
