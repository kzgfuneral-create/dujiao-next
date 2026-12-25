export interface GuestOrderAuth {
  email: string
  // 游客订单密码已下线：订单查询改为「订单号 + 手机号后四位」。
  // 这里保留字段只为兼容旧存档的 localStorage/sessionStorage 内容。
  order_password?: string
  // 查单凭据：订单号与手机号后四位。
  orderNo?: string
  last4?: string
}

const GUEST_ORDER_AUTH_KEY = 'guest_order_auth'
const EMPTY_GUEST_ORDER_AUTH: GuestOrderAuth = {
  email: '',
  order_password: '',
  orderNo: '',
  last4: '',
}

type GuestOrderAuthStorage = 'sessionStorage' | 'localStorage'

let volatileGuestOrderAuth: GuestOrderAuth | null = null

const normalizeGuestOrderAuth = (auth: Partial<GuestOrderAuth>): GuestOrderAuth => ({
  email: typeof auth.email === 'string' ? auth.email : '',
  order_password: typeof auth.order_password === 'string' ? auth.order_password : '',
  orderNo: typeof auth.orderNo === 'string' ? auth.orderNo : '',
  last4: typeof auth.last4 === 'string' ? auth.last4 : '',
})

// 游客订单不再有用户设置的订单密码，历史存档里的旧密码一并丢弃。
export const stripGuestOrderPassword = (auth: GuestOrderAuth): GuestOrderAuth => ({
  email: auth.email,
  order_password: '',
  orderNo: auth.orderNo,
  last4: auth.last4,
})

const cloneGuestOrderAuth = (auth: GuestOrderAuth): GuestOrderAuth => ({ ...auth })

const parseGuestOrderAuth = (raw: string | null): GuestOrderAuth | null => {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<GuestOrderAuth>
    return normalizeGuestOrderAuth(parsed)
  } catch {
    return null
  }
}

const readStorage = (storageName: GuestOrderAuthStorage, key: string): string | null => {
  try {
    return window[storageName].getItem(key)
  } catch {
    return null
  }
}

const writeStorage = (storageName: GuestOrderAuthStorage, key: string, value: string) => {
  try {
    window[storageName].setItem(key, value)
  } catch {
    // 浏览器禁用存储时由当前页面内存状态继续承接。
  }
}

const removeStorage = (storageName: GuestOrderAuthStorage, key: string) => {
  try {
    window[storageName].removeItem(key)
  } catch {
    // 浏览器禁用存储时只保留当前页面内存状态。
  }
}

// loadGuestOrderAuth 优先读取当前标签页的 sessionStorage，没有时再读
// localStorage。游客再次打开 /pay?guest=1&order_no=DJ… 时，同一浏览器应能继续支付。
export const loadGuestOrderAuth = (): GuestOrderAuth => {
  if (typeof window === 'undefined') {
    return cloneGuestOrderAuth(EMPTY_GUEST_ORDER_AUTH)
  }
  if (volatileGuestOrderAuth) {
    return cloneGuestOrderAuth(volatileGuestOrderAuth)
  }

  const sessionRaw = readStorage('sessionStorage', GUEST_ORDER_AUTH_KEY)
  const localRaw = readStorage('localStorage', GUEST_ORDER_AUTH_KEY)
  const sessionAuth = parseGuestOrderAuth(sessionRaw)
  const localAuth = parseGuestOrderAuth(localRaw)
  const parsed = sessionAuth || localAuth

  if (parsed) {
    volatileGuestOrderAuth = cloneGuestOrderAuth(parsed)
  }
  if (!sessionAuth && localAuth) {
    writeStorage('sessionStorage', GUEST_ORDER_AUTH_KEY, JSON.stringify(localAuth))
  }
  return cloneGuestOrderAuth(volatileGuestOrderAuth || EMPTY_GUEST_ORDER_AUTH)
}

export const saveGuestOrderAuth = (auth: GuestOrderAuth) => {
  if (typeof window === 'undefined') return
  const normalized = normalizeGuestOrderAuth(auth)
  volatileGuestOrderAuth = cloneGuestOrderAuth(normalized)
  writeStorage('sessionStorage', GUEST_ORDER_AUTH_KEY, JSON.stringify(normalized))
  writeStorage('localStorage', GUEST_ORDER_AUTH_KEY, JSON.stringify(normalized))
}

export const clearGuestOrderAuth = () => {
  volatileGuestOrderAuth = null
  if (typeof window === 'undefined') return
  removeStorage('sessionStorage', GUEST_ORDER_AUTH_KEY)
  removeStorage('localStorage', GUEST_ORDER_AUTH_KEY)
}
