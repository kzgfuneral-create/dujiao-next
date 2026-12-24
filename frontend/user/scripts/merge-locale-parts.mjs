#!/usr/bin/env node
/**
 * 把 locales/parts/*.json 分片深度合并进主 locale 文件。
 *
 * 用法：node scripts/merge-locale-parts.mjs [--check]
 *   --check  只做校验与预演，不写文件（打印将要发生的合并）
 *
 * 规则：
 *   - 主 locale 文件的既有 key 不被静默覆盖：同 key 不同值 → 报错退出。
 *   - 三语分片必须齐全（zh-CN / zh-TW / en-US）。
 *   - 主文件既有 key 顺序保持不变，新 key 追加到所属顶层分组末尾。
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const localesDir = join(here, '..', 'src', 'i18n', 'locales')
const partsDir = join(localesDir, 'parts')
const LOCALES = ['zh-CN', 'zh-TW', 'en-US']

const checkOnly = process.argv.includes('--check')

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function deepMerge(target, patch, path, conflicts) {
    for (const [key, value] of Object.entries(patch)) {
        const current = target[key]
        if (current === undefined) {
            target[key] = value
            continue
        }
        if (isPlainObject(current) && isPlainObject(value)) {
            deepMerge(current, value, [...path, key], conflicts)
            continue
        }
        if (JSON.stringify(current) !== JSON.stringify(value)) {
            conflicts.push(`${[...path, key].join('.')}  现有=${JSON.stringify(current)}  分片=${JSON.stringify(value)}`)
        }
    }
}

if (!existsSync(partsDir)) {
    console.log('没有分片目录，无需合并')
    process.exit(0)
}

const files = readdirSync(partsDir).filter((f) => f.endsWith('.json'))
if (files.length === 0) {
    console.log('没有分片文件，无需合并')
    process.exit(0)
}

// 分片名形如 checkout.zh-CN.json
const byLane = new Map()
for (const file of files) {
    const match = /^(.+)\.([a-z]{2}-[A-Z]{2})\.json$/.exec(file)
    if (!match) {
        console.error(`分片文件名不合规：${file}（应形如 checkout.zh-CN.json）`)
        process.exit(1)
    }
    const [, lane, locale] = match
    if (!LOCALES.includes(locale)) {
        console.error(`分片 locale 不支持：${file}`)
        process.exit(1)
    }
    if (!byLane.has(lane)) byLane.set(lane, {})
    byLane.get(lane)[locale] = join(partsDir, file)
}

// 三语齐全性
for (const [lane, map] of byLane) {
    const missing = LOCALES.filter((l) => !map[l])
    if (missing.length) {
        console.error(`分片 ${lane} 缺少语言：${missing.join(', ')}`)
        process.exit(1)
    }
}

const summary = []
for (const locale of LOCALES) {
    const mainPath = join(localesDir, `${locale}.json`)
    const main = JSON.parse(readFileSync(mainPath, 'utf8'))
    const conflicts = []

    for (const lane of [...byLane.keys()].sort()) {
        const patch = JSON.parse(readFileSync(byLane.get(lane)[locale], 'utf8'))
        deepMerge(main, patch, [locale], conflicts)
    }

    if (conflicts.length) {
        console.error(`\n[${locale}] 存在与既有文案冲突的 key（需人工确认，未写入）：`)
        for (const c of conflicts) console.error('  - ' + c)
        process.exit(1)
    }

    summary.push({ locale, added: countKeys(main) })
    if (!checkOnly) {
        writeFileSync(mainPath, JSON.stringify(main, null, 2) + '\n', 'utf8')
    }
}

function countKeys(obj) {
    let n = 0
    for (const v of Object.values(obj)) {
        n += isPlainObject(v) ? countKeys(v) : 1
    }
    return n
}

if (!checkOnly) {
    for (const file of files) rmSync(join(partsDir, file))
    console.log(`已合并 ${byLane.size} 个分片 × ${LOCALES.length} 种语言，并清理分片文件`)
} else {
    console.log(`[check] ${byLane.size} 个分片 × ${LOCALES.length} 种语言，无冲突`)
}
for (const s of summary) console.log(`  ${s.locale}: 现共 ${s.added} 个叶子 key`)
