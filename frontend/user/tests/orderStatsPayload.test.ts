import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeOrderStatsPayload } from '../src/utils/orderStats.ts'

/**
 * 回归测试：买家订单列表顶部“已完成/已交付”计数器曾恒显示 0。
 *
 * 后端 GET /api/v1/orders/stats 返回：
 *   { status_code: 0, msg: 'success', data: { total: 21, by_status: { canceled: 3, delivered: 18 } } }
 *
 * 前端读取路径必须能拿到 by_status.delivered = 18，而不是退化成 0。
 * 这里把订单统计的载荷归一化逻辑抽成纯函数并锁定行为，
 * 避免以后再次因为响应包装形态变化而静默回落到 0。
 */

test('standard wrapped payload yields the real delivered count', () => {
  const response = {
    data: {
      status_code: 0,
      msg: 'success',
      data: { total: 21, by_status: { canceled: 3, delivered: 18 } },
    },
  }
  const stats = normalizeOrderStatsPayload(response)
  assert.equal(stats.delivered, 18)
  assert.equal(stats.canceled, 3)
})

test('payload where data is directly by_status still resolves counts', () => {
  const response = { data: { status_code: 0, data: { canceled: 3, delivered: 18 } } }
  const stats = normalizeOrderStatsPayload(response)
  assert.equal(stats.delivered, 18)
})

test('payload where by_status sits at the top level still resolves counts', () => {
  const response = { data: { status_code: 0, by_status: { delivered: 18 } } }
  const stats = normalizeOrderStatsPayload(response)
  assert.equal(stats.delivered, 18)
})

test('missing payload degrades to empty stats rather than throwing', () => {
  assert.deepEqual(normalizeOrderStatsPayload({}), {})
  assert.deepEqual(normalizeOrderStatsPayload(undefined), {})
  assert.deepEqual(normalizeOrderStatsPayload({ data: { data: null } }), {})
})

test('counter reading never coerces a missing status key into a truthy number', () => {
  const stats = normalizeOrderStatsPayload({
    data: { data: { total: 21, by_status: { canceled: 3 } } },
  })
  // 缺失的 delivered 必须是 undefined，模板里的 `|| 0` 才能得到 0 而不是 NaN/其他
  assert.equal(stats.delivered ?? 0, 0)
  assert.equal(stats.canceled, 3)
})
