import test from 'node:test'
import assert from 'node:assert/strict'
import { orderChildrenHaveItems, shouldShowParentOrderItems } from '../src/utils/orderItemDisplay.ts'

test('parent items stay hidden when child orders already list the products', () => {
  const order = {
    items: [{ title: 'SIM' }],
    children: [{ items: [{ title: 'SIM' }] }],
  }
  assert.equal(orderChildrenHaveItems(order), true)
  assert.equal(shouldShowParentOrderItems(order), false)
})

test('parent items stay visible when children exist but have no items', () => {
  const order = {
    items: [{ title: 'SIM' }],
    children: [{ items: [] }, { order_no: 'DJ-01' }],
  }
  assert.equal(orderChildrenHaveItems(order), false)
  assert.equal(shouldShowParentOrderItems(order), true)
})

test('parent items stay visible when the order has no children', () => {
  assert.equal(shouldShowParentOrderItems({ items: [{ title: 'SIM' }] }), true)
  assert.equal(shouldShowParentOrderItems({ items: [{ title: 'SIM' }], children: [] }), true)
})
