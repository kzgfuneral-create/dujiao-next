import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ESIM_ADDRESS_EXEMPT_FIELD_KEYS,
  ESIM_FIELD_KEYS,
  isEsimAddressExemptField,
  isEsimManualForm,
  isEsimValue,
  isManualFieldRequired,
} from '../src/utils/esimAddressExempt.ts'

const addressField = { key: 'shipping_address', required: true }
const otherField = { key: 'card_type', required: true }

test('isEsimValue matches eSIM keywords case-insensitively', () => {
  assert.equal(isEsimValue('eSIM'), true)
  assert.equal(isEsimValue('ESIM'), true)
  assert.equal(isEsimValue(' e-sim '), true)
  assert.equal(isEsimValue('电子卡'), true)
  assert.equal(isEsimValue('電子卡'), true)
  assert.equal(isEsimValue('虚拟卡'), true)
  assert.equal(isEsimValue('虛擬卡'), true)
})

test('isEsimValue rejects physical SIM and empty values', () => {
  assert.equal(isEsimValue('Physical SIM'), false)
  assert.equal(isEsimValue('实体卡'), false)
  assert.equal(isEsimValue('實體卡'), false)
  assert.equal(isEsimValue(''), false)
  assert.equal(isEsimValue('   '), false)
  assert.equal(isEsimValue(null), false)
  assert.equal(isEsimValue(undefined), false)
})

test('isEsimManualForm detects eSIM from any card type field', () => {
  for (const key of ESIM_FIELD_KEYS) {
    assert.equal(isEsimManualForm({ [key]: 'eSIM' }), true, `expected ${key} to detect eSIM`)
  }
})

test('isEsimManualForm handles array values (checkbox / multi-select)', () => {
  assert.equal(isEsimManualForm({ card_type: ['Physical SIM', 'eSIM'] }), true)
  assert.equal(isEsimManualForm({ card_type: ['Physical SIM'] }), false)
})

test('isEsimManualForm returns false when no card type field is present', () => {
  assert.equal(isEsimManualForm(undefined), false)
  assert.equal(isEsimManualForm(null), false)
  assert.equal(isEsimManualForm({}), false)
  assert.equal(isEsimManualForm({ shipping_address: 'somewhere' }), false)
})

test('isEsimAddressExemptField only covers address fields', () => {
  for (const key of ESIM_ADDRESS_EXEMPT_FIELD_KEYS) {
    assert.equal(isEsimAddressExemptField(key), true, `expected ${key} to be exempt`)
  }
  assert.equal(isEsimAddressExemptField('card_type'), false)
  assert.equal(isEsimAddressExemptField('phone'), false)
})

test('shipping address stays required for physical SIM', () => {
  const values = { card_type: 'Physical SIM' }
  assert.equal(isManualFieldRequired(addressField, values), true)
})

test('shipping address is exempt when eSIM is selected', () => {
  const values = { card_type: 'eSIM' }
  assert.equal(isManualFieldRequired(addressField, values), false)
})

test('shipping address is exempt for every exempt field key', () => {
  for (const key of ESIM_ADDRESS_EXEMPT_FIELD_KEYS) {
    const field = { key, required: true }
    assert.equal(isManualFieldRequired(field, { card_type: 'eSIM' }), false, `expected ${key} to be exempt`)
    assert.equal(isManualFieldRequired(field, { card_type: 'Physical SIM' }), true, `expected ${key} to stay required`)
  }
})

test('non-address required fields are never exempted by eSIM', () => {
  const values = { card_type: 'eSIM' }
  assert.equal(isManualFieldRequired(otherField, values), true)
  assert.equal(isManualFieldRequired({ key: 'phone', required: true }, values), true)
})

test('fields not marked required in schema stay optional', () => {
  const optional = { key: 'shipping_address', required: false }
  assert.equal(isManualFieldRequired(optional, { card_type: 'Physical SIM' }), false)
  assert.equal(isManualFieldRequired(optional, { card_type: 'eSIM' }), false)
})

// 回归：标签上的必填星号必须走 isManualFieldRequired，
// 不能直接读 field.required —— 否则 eSIM 选中也仍会显示收货地址必填星号。
test('label asterisk follows isManualFieldRequired, not raw field.required', () => {
  const required = { key: 'shipping_address', required: true }
  const optional = { key: 'shipping_address', required: false }

  // eSIM：原始 required 为 true，但标签不应显示星号
  assert.equal(isManualFieldRequired(required, { card_type: 'eSIM' }), false)
  // 实体卡：仍显示星号
  assert.equal(isManualFieldRequired(required, { card_type: 'Physical SIM' }), true)
  // 其它必填字段不受 eSIM 豁免影响，星号照常显示
  assert.equal(isManualFieldRequired({ key: 'receiver_phone', required: true }, { card_type: 'eSIM' }), true)
  // schema 未标 required 的字段永远不显示星号
  assert.equal(isManualFieldRequired(optional, { card_type: 'Physical SIM' }), false)
})
