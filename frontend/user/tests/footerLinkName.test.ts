import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveFooterLinkName } from '../src/utils/resellerSiteConfig.ts'

test('footer link name prefers name_json by current locale', () => {
  const link = {
    name_json: { 'zh-CN': '物流查询', 'zh-TW': '物流查詢', 'en-US': 'Tracking' },
    url: 'https://t.17track.net/zh-cn',
    name: '物流查询',
  }
  assert.equal(resolveFooterLinkName(link, 'zh-CN'), '物流查询')
  assert.equal(resolveFooterLinkName(link, 'zh-TW'), '物流查詢')
  assert.equal(resolveFooterLinkName(link, 'en-US'), 'Tracking')
})

test('footer link name falls back to legacy name string when name_json missing', () => {
  assert.equal(
    resolveFooterLinkName({ name: '帮助中心', url: 'https://example.test/help' }, 'en-US'),
    '帮助中心',
  )
})

test('footer link name falls back to legacy name object when name_json missing', () => {
  assert.equal(
    resolveFooterLinkName({ name: { 'zh-CN': '帮助', 'en-US': 'Help' } }, 'en-US'),
    'Help',
  )
})

test('footer link name returns empty string for missing or blank links', () => {
  assert.equal(resolveFooterLinkName(null, 'zh-CN'), '')
  assert.equal(resolveFooterLinkName(undefined, 'zh-CN'), '')
  assert.equal(resolveFooterLinkName({}, 'zh-CN'), '')
  assert.equal(resolveFooterLinkName({ name: '   ' }, 'zh-CN'), '')
})
