import test from 'node:test'
import assert from 'node:assert/strict'
import { filterStorefrontCategories, isStorefrontCategory } from '../src/utils/storefrontCategories.ts'

test('只保留香港、英国及欧洲、美国三个分类', () => {
  assert.equal(isStorefrontCategory(2), true)
  assert.equal(isStorefrontCategory(6), true)
  assert.equal(isStorefrontCategory(15), true)
  assert.equal(isStorefrontCategory(14), false) // 泰国
  assert.equal(isStorefrontCategory(4), false) // 韩国
  assert.equal(isStorefrontCategory(3), false) // 日本
})

test('过滤后只剩三个在售分类，且不改动原始数据', () => {
  const source = [
    { id: 2, name: '香港' },
    { id: 6, name: '英国及欧洲' },
    { id: 15, name: '美国' },
    { id: 14, name: '泰国' },
    { id: 4, name: '韩国' },
    { id: 3, name: '日本' },
  ]
  const filtered = filterStorefrontCategories(source)
  assert.deepEqual(filtered.map((c) => c.id).sort((a, b) => a - b), [2, 6, 15])
  assert.equal(source.length, 6, '原始分类数组不应被修改')
})
