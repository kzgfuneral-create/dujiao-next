import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compressProductImageUrl,
  hkTraditionalDetailAlreadyComplete,
  rewriteProductContent,
  rewriteProductCopy,
  sanitizeStorefrontCopy,
} from '../src/utils/storefrontCopy.ts'

test('sanitizeStorefrontCopy 去掉未售地区和免实名插卡即用', () => {
  const text = sanitizeStorefrontCopy('我们精选香港、日本、韩国、泰国、美国与欧洲的优质号码线路，免实名注册、插卡即用')
  assert.equal(text.includes('日本'), false)
  assert.equal(text.includes('免实名'), false)
  assert.equal(text.includes('插卡即用'), false)
  assert.match(text, /香港、英国及欧洲、美国/)
})

test('rewriteProductCopy 修正美国卡续费和实体卡发货文案', () => {
  const text = rewriteProductCopy(
    'tmobile-us-sim',
    'zh-CN',
    '实体卡 / eSIM 均可，同一商品下单时备注即可。基础套餐 1：100MB（续费约 3 美元/月）',
  )
  assert.match(text, /实体卡发货，付款后 24–48 小时内寄出/)
  assert.equal(text.includes('请在结算页选择实体卡或 eSIM'), false)
  assert.equal(text.includes('续费约 3 美元/月'), false)
})

test('rewriteProductContent 繁体香港详情只补一次适合谁', () => {
  // HTML 正文走 rewriteProductContent（v-html 路径），才会补上「适合谁」等 HTML 块；
  // rewriteProductCopy 是纯文本路径，绝不能追加 HTML，否则描述里的标签会被转义成字面量。
  const first = rewriteProductContent('cmhk-ai-sim', 'zh-TW', '<h3>產品亮點</h3><p>可充值續費</p>')
  assert.match(first, /適合誰/)
  assert.match(first, /可儲值續費/)
  const second = rewriteProductContent('cmhk-ai-sim', 'zh-TW', first)
  assert.equal(second.split('適合誰').length - 1, 1)
  assert.equal(hkTraditionalDetailAlreadyComplete(first), true)
})

test('rewriteProductCopy 纯文本路径不追加 HTML 标签', () => {
  const text = rewriteProductCopy('cmhk-ai-sim', 'zh-TW', '<h3>產品亮點</h3><p>可充值續費</p>')
  assert.match(text, /可儲值續費/)
  assert.equal(text.includes('適合誰'), false)
})

test('compressProductImageUrl 只替换已知原图', () => {
  assert.equal(
    compressProductImageUrl('https://0xsim.shop/uploads/product/2026/12/2a3f36ab-f670-4e16-ad01-f61fda99aed4.png'),
    '/uploads/wl/products/cmhk-ai-sim.jpg',
  )
  assert.equal(compressProductImageUrl('/uploads/product/other.png'), '/uploads/product/other.png')
})
