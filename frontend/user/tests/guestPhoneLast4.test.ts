import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { deriveGuestPhoneLast4 } from '../src/utils/guestPhoneLast4.ts'

test('deriveGuestPhoneLast4 reads receiver_phone from checkout form data', () => {
  assert.equal(
    deriveGuestPhoneLast4({
      '12': { receiver_phone: '13800138000', receiver_name: 'Li' },
    }),
    '8000',
  )
})

test('deriveGuestPhoneLast4 still works after the product list is gone', () => {
  // 下单成功后 cart / buy-now 会被清空，商品列表随之变空；
  // 只要表单值还在，后四位就必须能推导出来。
  assert.equal(
    deriveGuestPhoneLast4({
      '7': { contact_phone: '+86 139-0000-5678' },
    }),
    '5678',
  )
})

test('deriveGuestPhoneLast4 returns empty when no phone field is present', () => {
  assert.equal(deriveGuestPhoneLast4({ '1': { receiver_name: 'Li' } }), '')
  assert.equal(deriveGuestPhoneLast4({}), '')
  assert.equal(deriveGuestPhoneLast4(null), '')
})

test('checkout captures guest last4 before clearing cart or buy-now state', () => {
  const source = readFileSync(new URL('../src/composables/useCheckout.ts', import.meta.url), 'utf8')
  const submitStart = source.indexOf('const handleSubmit = async () => {')
  assert.ok(submitStart >= 0, 'useCheckout.ts must declare handleSubmit')
  const submitSource = source.slice(submitStart)
  const captureIdx = submitSource.indexOf('deriveGuestPhoneLast4(')
  const clearIdx = submitSource.indexOf('clearSourceStore()')
  const saveIdx = submitSource.indexOf('saveGuestOrderAuth(')
  assert.ok(captureIdx >= 0, 'handleSubmit must derive guest phone last4')
  assert.ok(clearIdx >= 0, 'handleSubmit must clear cart or buy-now state after a successful order')
  assert.ok(saveIdx >= 0, 'handleSubmit must save guest order auth for the payment page')
  assert.ok(
    captureIdx < clearIdx,
    'guest last4 must be derived before clearSourceStore(), otherwise the payment page falls back to the credential form',
  )
  assert.ok(clearIdx < saveIdx, 'guest auth is saved after the source store is cleared, so last4 must already be captured')
})
