/**
 * @vitest-environment node
 *
 * 该用例要跑真实的 Vite/esbuild 生产构建，jsdom 会破坏 esbuild 依赖的
 * TextEncoder/Uint8Array 不变式。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { describe, expect, it } from 'vitest'

const adminRoot = fileURLToPath(new URL('..', import.meta.url))

async function buildAdmin(fullstack: boolean): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), fullstack ? 'admin-fullstack-' : 'admin-build-'))
  const previous = process.env.VITE_FULLSTACK
  if (fullstack) {
    process.env.VITE_FULLSTACK = '1'
  } else {
    delete process.env.VITE_FULLSTACK
  }
  try {
    await build({
      configFile: join(adminRoot, 'vite.config.ts'),
      root: adminRoot,
      logLevel: 'error',
      build: {
        outDir,
        emptyOutDir: true,
      },
    })
    return outDir
  } finally {
    if (previous === undefined) {
      delete process.env.VITE_FULLSTACK
    } else {
      process.env.VITE_FULLSTACK = previous
    }
  }
}

function readEntryBundle(outDir: string): { html: string; js: string } {
  const html = readFileSync(join(outDir, 'index.html'), 'utf8')
  const match = html.match(/src="\.\/assets\/(index-[^"]+\.js)"/) || html.match(/src="\/assets\/(index-[^"]+\.js)"/)
  if (!match) {
    throw new Error(`missing admin entry script in ${outDir}/index.html`)
  }
  return { html, js: readFileSync(join(outDir, 'assets', match[1]), 'utf8') }
}

function assertLazyChunksStayOffStorefrontRoot(js: string) {
  expect(js).not.toMatch(/function\([A-Za-z_$][\w$]*\)\{return"\/"\+[A-Za-z_$][\w$]*\}/)
  expect(js).not.toContain('"/assets/')
  expect(js).not.toContain("'/assets/")
  // 根路径助手会把 "assets/Dashboard-xxx.js" 拼成 "/assets/Dashboard-xxx.js"。
  expect(js.includes('"assets/') && js.includes('return"/"+')).toBe(false)
}

describe('admin production asset base', () => {
  it('keeps lazy chunks off the storefront root /assets/ for the default production build', async () => {
    const outDir = await buildAdmin(false)
    try {
      const { html, js } = readEntryBundle(outDir)
      expect(html).not.toContain('src="/assets/')
      expect(html).not.toContain('href="/assets/')
      assertLazyChunksStayOffStorefrontRoot(js)
      expect(js).toContain('new URL(')
    } finally {
      rmSync(outDir, { recursive: true, force: true })
    }
  }, 120_000)

  it('keeps lazy chunks off the storefront root /assets/ for the fullstack build', async () => {
    const outDir = await buildAdmin(true)
    try {
      const { html, js } = readEntryBundle(outDir)
      expect(html).toContain('__DJ_ADMIN_BASE__')
      expect(html).not.toContain('src="/assets/')
      expect(html).not.toContain('href="/assets/')
      assertLazyChunksStayOffStorefrontRoot(js)
      expect(js).toContain('new URL(')
    } finally {
      rmSync(outDir, { recursive: true, force: true })
    }
  }, 120_000)
})
