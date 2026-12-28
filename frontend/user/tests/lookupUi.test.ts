import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const lookupSource = readFileSync(new URL('../../../ops/wl/lookup-ui.js', import.meta.url), 'utf8')

type FakeEl = {
  id: string
  className: string
  tagName: string
  style: Record<string, string>
  children: FakeEl[]
  parentElement: FakeEl | null
  nextSibling: FakeEl | null
  textContent: string
  innerHTML: string
  value: string
  placeholder: string
  dataset: Record<string, string>
  listeners: Record<string, Array<(ev?: unknown) => void>>
  appendChild: (child: FakeEl) => FakeEl
  insertBefore: (child: FakeEl, ref: FakeEl | null) => FakeEl
  remove: () => void
  addEventListener: (type: string, fn: (ev?: unknown) => void) => void
  querySelector: (sel: string) => FakeEl | null
  querySelectorAll: (sel: string) => FakeEl[]
  closest: (sel: string) => FakeEl | null
  contains: (node: FakeEl | null) => boolean
}

const createEl = (tag: string): FakeEl => {
  const el: FakeEl = {
    id: '',
    className: '',
    tagName: tag.toUpperCase(),
    style: {},
    children: [],
    parentElement: null,
    nextSibling: null,
    textContent: '',
    innerHTML: '',
    value: '',
    placeholder: '',
    dataset: {},
    listeners: {},
    appendChild(child) {
      child.parentElement = el
      el.children.push(child)
      refreshSiblings(el)
      return child
    },
    insertBefore(child, ref) {
      child.parentElement = el
      const idx = ref ? el.children.indexOf(ref) : -1
      if (idx >= 0) el.children.splice(idx, 0, child)
      else el.children.push(child)
      refreshSiblings(el)
      return child
    },
    remove() {
      if (!el.parentElement) return
      const parent = el.parentElement
      parent.children = parent.children.filter((c) => c !== el)
      el.parentElement = null
      el.nextSibling = null
      refreshSiblings(parent)
    },
    addEventListener(type, fn) {
      ;(el.listeners[type] ||= []).push(fn)
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null
    },
    querySelectorAll(sel) {
      const out: FakeEl[] = []
      const walk = (node: FakeEl) => {
        if (matches(node, sel)) out.push(node)
        node.children.forEach(walk)
      }
      el.children.forEach(walk)
      return out
    },
    closest(sel) {
      let cur: FakeEl | null = el
      while (cur) {
        if (matches(cur, sel)) return cur
        cur = cur.parentElement
      }
      return null
    },
    contains(node) {
      if (!node) return false
      if (node === el) return true
      return el.children.some((child) => child === node || child.contains(node))
    },
  }
  Object.defineProperty(el, 'innerHTML', {
    configurable: true,
    get() {
      return (el as FakeEl & { _html?: string })._html || ''
    },
    set(value: string) {
      ;(el as FakeEl & { _html?: string })._html = value
      el.textContent = value.replace(/<[^>]+>/g, '')
      hydrateFromHtml(el, value)
    },
  })
  return el
}

const matches = (node: FakeEl, sel: string): boolean => {
  if (sel === 'main h1') return node.tagName === 'H1' && Boolean(findAncestor(node, 'MAIN'))
  if (sel === 'main') return node.tagName === 'MAIN'
  if (sel === 'main input') return node.tagName === 'INPUT' && Boolean(findAncestor(node, 'MAIN'))
  if (sel === 'main .my-6') return node.className.split(/\s+/).includes('my-6') && Boolean(findAncestor(node, 'MAIN'))
  if (sel === 'main .border-dashed, main .ox-guest-empty') {
    return (node.className.split(/\s+/).includes('border-dashed') || node.className.split(/\s+/).includes('ox-guest-empty'))
      && Boolean(findAncestor(node, 'MAIN'))
  }
  if (sel === 'main div.border-dashed') {
    return node.tagName === 'DIV' && node.className.split(/\s+/).includes('border-dashed') && Boolean(findAncestor(node, 'MAIN'))
  }
  if (sel === 'span') return node.tagName === 'SPAN'
  if (sel === 'h1') return node.tagName === 'H1'
  if (sel === 'p') return node.tagName === 'P'
  if (sel === 'div.rounded-xl') return node.tagName === 'DIV' && node.className.split(/\s+/).includes('rounded-xl')
  if (sel === 'div.grid') return node.tagName === 'DIV' && node.className.split(/\s+/).includes('grid')
  if (sel.startsWith('div[class*="')) return node.tagName === 'DIV'
  return false
}

const refreshSiblings = (parent: FakeEl) => {
  parent.children.forEach((child, index) => {
    child.nextSibling = parent.children[index + 1] || null
  })
}

const findAncestor = (node: FakeEl, tag: string): FakeEl | null => {
  let cur = node.parentElement
  while (cur) {
    if (cur.tagName === tag) return cur
    cur = cur.parentElement
  }
  return null
}

const hydrateFromHtml = (host: FakeEl, html: string) => {
  host.children = []
  const inputRe = /<input([^>]*)>/g
  let match: RegExpExecArray | null
  while ((match = inputRe.exec(html))) {
    const input = createEl('input')
    const attrs = match[1]
    const id = /id="([^"]+)"/.exec(attrs)
    const ph = /placeholder="([^"]+)"/.exec(attrs)
    if (id) input.id = id[1]
    if (ph) input.placeholder = ph[1]
    host.appendChild(input)
  }
  const button = /<button([^>]*)>/.exec(html)
  if (button) {
    const btn = createEl('button')
    const id = /id="([^"]+)"/.exec(button[1])
    if (id) btn.id = id[1]
    host.appendChild(btn)
  }
  const res = /<div id="ox-res"><\/div>/.exec(html)
  if (res) {
    const box = createEl('div')
    box.id = 'ox-res'
    host.appendChild(box)
  }
}

const collectById = (root: FakeEl, id: string): FakeEl | null => {
  if (root.id === id) return root
  for (const child of root.children) {
    const found = collectById(child, id)
    if (found) return found
  }
  return null
}

const createStorage = () => {
  const values = new Map<string, string>()
  return {
    getItem(key: string) {
      return values.has(key) ? values.get(key)! : null
    },
    setItem(key: string, value: string) {
      values.set(key, String(value))
    },
    removeItem(key: string) {
      values.delete(key)
    },
  }
}

const flush = async () => {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const bootLookup = (fetchImpl: (url: string) => Promise<{ json: () => Promise<unknown> }>) => {
  const html = createEl('html')
  const body = createEl('body')
  const main = createEl('main')
  const head = createEl('div')
  head.className = 'my-6'
  const h1 = createEl('h1')
  h1.textContent = '订单查询'
  const subtitle = createEl('p')
  subtitle.textContent = '订单号 + 手机号后四位，无需登录'
  head.appendChild(h1)
  head.appendChild(subtitle)
  const wrap = createEl('div')
  wrap.appendChild(head)
  main.appendChild(wrap)
  body.appendChild(main)
  html.appendChild(body)

  const localStorage = createStorage()
  const sessionStorage = createStorage()
  const document = {
    documentElement: { lang: 'zh-CN' },
    body,
    createElement: (tag: string) => createEl(tag),
    getElementById: (id: string) => collectById(body, id) || collectById(html, id),
    querySelector: (sel: string) => html.querySelector(sel) || body.querySelector(sel) || (matches(main, sel) ? main : null),
    querySelectorAll: (sel: string) => {
      const found = [...html.querySelectorAll(sel), ...body.querySelectorAll(sel)]
      if (matches(main, sel)) found.unshift(main)
      return found
    },
  }

  const windowObj: Record<string, unknown> = {
    addEventListener() {},
    localStorage,
    sessionStorage,
  }

  const context = {
    window: windowObj,
    document,
    location: { pathname: '/guest/orders' },
    localStorage,
    sessionStorage,
    fetch: fetchImpl,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    setTimeout,
    encodeURIComponent,
    console,
  }
  windowObj.document = document
  windowObj.location = context.location
  windowObj.fetch = fetchImpl
  windowObj.MutationObserver = context.MutationObserver
  windowObj.setTimeout = setTimeout

  vm.runInNewContext(lookupSource, context, { filename: 'lookup-ui.js' })
  return { document, localStorage, sessionStorage, body }
}

test('lookup-ui formats string total_amount and shows the order summary', async () => {
  const { document, localStorage, sessionStorage } = bootLookup(async (url) => {
    assert.match(url, /\/api\/v1\/guest\/orders\/lookup\?/)
    assert.match(url, /order_no=DJ20261228105523284035/)
    assert.match(url, /last4=8000/)
    return {
      json: async () => ({
        status_code: 0,
        data: {
          order_no: 'DJ20261228105523284035',
          status: 'pending_payment',
          currency: 'CNY',
          total_amount: '198.00',
          items: [{ title: { 'zh-CN': '香港 20GB · 365天' }, quantity: 1 }],
        },
      }),
    }
  })

  const orderInput = document.getElementById('ox-on')
  const last4Input = document.getElementById('ox-l4')
  const button = document.getElementById('ox-go')
  assert.ok(orderInput && last4Input && button)
  orderInput.value = 'DJ20261228105523284035'
  last4Input.value = '8000'
  button.listeners.click[0]()
  await flush()

  const result = document.getElementById('ox-res')
  assert.ok(result)
  assert.match(result.innerHTML, /DJ20261228105523284035/)
  assert.match(result.innerHTML, /198\.00/)
  assert.match(result.innerHTML, /待付款/)
  assert.match(result.innerHTML, /white-space:nowrap/)
  assert.match(result.innerHTML, /香港 20GB · 365天/)
  assert.doesNotMatch(result.innerHTML, /网络错误/)
  assert.match(result.innerHTML, /\/pay\?guest=1&order_no=DJ20261228105523284035/)

  const saved = JSON.parse(localStorage.getItem('guest_order_auth') || '{}')
  assert.equal(saved.orderNo, 'DJ20261228105523284035')
  assert.equal(saved.last4, '8000')
  assert.equal(sessionStorage.getItem('guest_order_auth'), localStorage.getItem('guest_order_auth'))
})

test('lookup-ui still renders numeric total_amount', async () => {
  const { document } = bootLookup(async () => ({
    json: async () => ({
      status_code: 0,
      data: {
        order_no: 'DJNUM',
        status: 'canceled',
        currency: 'CNY',
        total_amount: 198,
        items: [],
      },
    }),
  }))
  document.getElementById('ox-on')!.value = 'DJNUM'
  document.getElementById('ox-l4')!.value = '8000'
  document.getElementById('ox-go')!.listeners.click[0]()
  await flush()
  const result = document.getElementById('ox-res')!
  assert.match(result.innerHTML, /198\.00/)
  assert.match(result.innerHTML, /已取消/)
  assert.match(result.innerHTML, /white-space:nowrap/)
  assert.doesNotMatch(result.innerHTML, /网络错误/)
})

test('lookup-ui keeps last-four verification and does not save failed lookups', async () => {
  const { document, localStorage } = bootLookup(async () => ({
    json: async () => ({ status_code: 404, msg: 'not found' }),
  }))
  document.getElementById('ox-on')!.value = 'DJ20261228105523284035'
  document.getElementById('ox-l4')!.value = '0000'
  document.getElementById('ox-go')!.listeners.click[0]()
  await flush()
  const result = document.getElementById('ox-res')!
  assert.match(result.innerHTML, /查询失败，请核对订单号和手机号后四位/)
  assert.equal(localStorage.getItem('guest_order_auth'), null)
})

test('lookup-ui source no longer calls toFixed on the raw amount field', () => {
  assert.doesNotMatch(lookupSource, /d\.total_amount\.toFixed/)
  assert.match(lookupSource, /\/api\/v1\/guest\/orders\/lookup/)
  assert.match(lookupSource, /guest_order_auth/)
})
