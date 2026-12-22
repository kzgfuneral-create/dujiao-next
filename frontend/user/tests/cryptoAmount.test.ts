import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildExactAmount,
  fromBaseUnits,
  guessCryptoDecimals,
  guessCryptoUnitLabel,
  toBaseUnits,
} from '../src/utils/cryptoAmount.ts'

test('toBaseUnits uses integer arithmetic, not float', () => {
  // 0.07 在 18 位精度下必须是 70000000000000000。
  // 用浮点计算会得到 70000000000000008，这是链上付款匹配失败的经典原因。
  assert.equal(toBaseUnits('0.07', 18), '70000000000000000')
  assert.equal(toBaseUnits('0.07', 6), '70000')
  assert.equal(toBaseUnits('1.5', 18), '1500000000000000000')
  assert.equal(toBaseUnits('1', 18), '1000000000000000000')
  assert.equal(toBaseUnits('0', 18), '0')
})

test('toBaseUnits truncates extra decimals instead of rounding', () => {
  // 截断而非四舍五入，保证展示值不会与用户实际需要转出的金额不一致。
  assert.equal(toBaseUnits('0.0799999', 6), '79999')
  assert.equal(toBaseUnits('0.0799999', 6), toBaseUnits('0.079999', 6))
  assert.equal(toBaseUnits('1.005', 2), '100')
})

test('toBaseUnits rejects invalid input', () => {
  assert.equal(toBaseUnits('', 18), null)
  assert.equal(toBaseUnits('abc', 18), null)
  assert.equal(toBaseUnits('-1', 18), null)
  assert.equal(toBaseUnits('1.5', -1), null)
})

test('fromBaseUnits restores decimal form', () => {
  assert.equal(fromBaseUnits('70000000000000000', 18), '0.07')
  assert.equal(fromBaseUnits('70000', 6), '0.07')
  assert.equal(fromBaseUnits('1000000000000000000', 18), '1')
  assert.equal(fromBaseUnits('0', 18), '0')
  assert.equal(fromBaseUnits('1500000', 6), '1.5')
})

test('fromBaseUnits round trips with toBaseUnits', () => {
  for (const amount of ['0.07', '1', '23.09', '0.5', '154.7', '0.000001']) {
    for (const decimals of [6, 18]) {
      const base = toBaseUnits(amount, decimals)
      assert.notEqual(base, null)
      assert.equal(fromBaseUnits(base!, decimals), amount)
    }
  }
})

test('guessCryptoDecimals distinguishes BEP20 (18) from TRC20 (6)', () => {
  assert.equal(guessCryptoDecimals('bsc-usdt', 'bsc'), 18)
  assert.equal(guessCryptoDecimals('tron-usdt', 'tron'), 6)
  assert.equal(guessCryptoDecimals('', ''), 0)
})

test('guessCryptoUnitLabel maps chains to their base unit', () => {
  assert.equal(guessCryptoUnitLabel('bsc'), 'wei')
  assert.equal(guessCryptoUnitLabel('tron'), 'sun')
})

test('buildExactAmount prefers server provided decimals', () => {
  const exact = buildExactAmount('0.07', 'bsc-usdt', 'bsc', 18)
  assert.notEqual(exact, null)
  assert.equal(exact!.baseUnits, '70000000000000000')
  assert.equal(exact!.decimal, '0.07')
  assert.equal(exact!.decimals, 18)
  assert.equal(exact!.unitLabel, 'wei')
})

test('buildExactAmount falls back to chain inference when server omits decimals', () => {
  const exact = buildExactAmount('0.07', 'tron-usdt', 'tron')
  assert.notEqual(exact, null)
  assert.equal(exact!.baseUnits, '70000')
  assert.equal(exact!.decimals, 6)
})

test('buildExactAmount returns null when decimals cannot be determined', () => {
  assert.equal(buildExactAmount('0.07', 'weird-token', 'weird-chain'), null)
  assert.equal(buildExactAmount('', 'bsc-usdt', 'bsc', 18), null)
})
