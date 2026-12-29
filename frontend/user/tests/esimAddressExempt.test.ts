import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ESIM_ADDRESS_EXEMPT_FIELD_KEYS,
  isManualFieldRequired,
} from '../src/utils/esimAddressExempt.ts'

const addressField = { key: 'shipping_address', required: true }
const optionalField = { key: 'note', required: false }

test('physical SIM only: shipping address stays required', () => {
  for (const key of ESIM_ADDRESS_EXEMPT_FIELD_KEYS) {
    assert.equal(isManualFieldRequired({ key, required: true }, {}), true)
    assert.equal(isManualFieldRequired({ key, required: true }, { card_type: 'eSIM' }), true)
  }
})

test('isManualFieldRequired follows schema required flag', () => {
  assert.equal(isManualFieldRequired(addressField, {}), true)
  assert.equal(isManualFieldRequired(optionalField, {}), false)
  assert.equal(isManualFieldRequired({ key: 'card_type', required: true }, {}), true)
})
