import test from 'node:test'
import assert from 'node:assert/strict'
import { commissionOrderNo, formatAffiliateConversionRate } from '../src/utils/affiliateDisplay.ts'

test('commissionOrderNo shows the real order number when present', () => {
  assert.equal(commissionOrderNo({ order_no: 'DJ20261218061640248329' }), 'DJ20261218061640248329')
})

test('commissionOrderNo does not invent an order number', () => {
  assert.equal(commissionOrderNo({}), '-')
  assert.equal(commissionOrderNo({ order_no: '   ' }), '-')
  assert.equal(commissionOrderNo(null), '-')
})

test('conversion rate matches displayed clicks and valid orders', () => {
  assert.equal(formatAffiliateConversionRate(18, 9, '无法计算'), '50.00%')
  assert.equal(formatAffiliateConversionRate(3, 1, '无法计算'), '33.33%')
})

test('conversion rate cannot be calculated when clicks are 0', () => {
  assert.equal(formatAffiliateConversionRate(0, 18, '无法计算'), '无法计算')
  assert.equal(formatAffiliateConversionRate(0, 0, '无法计算'), '无法计算')
})
