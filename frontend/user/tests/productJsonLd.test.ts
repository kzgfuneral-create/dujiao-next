import test from 'node:test'
import assert from 'node:assert/strict'
import {
  jsonLdContainsProduct,
  hasExistingProductJsonLd,
  PRODUCT_JSON_LD_KEY,
} from '../src/utils/productJsonLd.ts'

/** 极简 DOM 替身：只需要 querySelectorAll('script[type="application/ld+json"]') */
const fakeDoc = (scripts: Array<{ text: string; hid?: string }>) => {
  const elements = scripts.map((item) => ({
    textContent: item.text,
    getAttribute: (name: string) => (name === 'data-hid' ? (item.hid ?? null) : null),
  }))
  return {
    querySelectorAll: (selector: string) => {
      assert.equal(selector, 'script[type="application/ld+json"]')
      return elements
    },
  } as unknown as Document
}

test('jsonLdContainsProduct detects plain product objects', () => {
  assert.equal(jsonLdContainsProduct({ '@type': 'Product', name: 'x' }), true)
  assert.equal(jsonLdContainsProduct({ '@type': 'Organization', name: 'x' }), false)
  assert.equal(jsonLdContainsProduct(null), false)
  assert.equal(jsonLdContainsProduct('Product'), false)
})

test('jsonLdContainsProduct detects product inside arrays and @graph', () => {
  assert.equal(jsonLdContainsProduct([{ '@type': 'Organization' }, { '@type': 'Product' }]), true)
  assert.equal(jsonLdContainsProduct({ '@graph': [{ '@type': 'Product' }] }), true)
  assert.equal(jsonLdContainsProduct({ '@type': ['Organization', 'Product'] }), true)
  assert.equal(jsonLdContainsProduct({ '@type': ['Organization'] }), false)
})

test('hasExistingProductJsonLd detects the prerendered product json-ld', () => {
  const doc = fakeDoc([
    { text: JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: '香港 20GB' }) },
  ])
  assert.equal(hasExistingProductJsonLd(doc), true)
})

test('hasExistingProductJsonLd ignores non-product json-ld', () => {
  const doc = fakeDoc([
    { text: JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: '0xSIM' }) },
  ])
  assert.equal(hasExistingProductJsonLd(doc), false)
})

test('hasExistingProductJsonLd ignores the json-ld injected by this module', () => {
  const doc = fakeDoc([
    { text: JSON.stringify({ '@type': 'Product', name: 'x' }), hid: PRODUCT_JSON_LD_KEY },
  ])
  assert.equal(hasExistingProductJsonLd(doc), false)
})

test('hasExistingProductJsonLd falls back to text matching on broken json', () => {
  const doc = fakeDoc([
    { text: '{"@type": "Product", "name": broken' },
  ])
  assert.equal(hasExistingProductJsonLd(doc), true)
})

test('hasExistingProductJsonLd survives broken json without product type', () => {
  const doc = fakeDoc([
    { text: '{"@type": "Organization", broken' },
  ])
  assert.equal(hasExistingProductJsonLd(doc), false)
})

test('hasExistingProductJsonLd returns false when no json-ld exists', () => {
  assert.equal(hasExistingProductJsonLd(fakeDoc([])), false)
})
