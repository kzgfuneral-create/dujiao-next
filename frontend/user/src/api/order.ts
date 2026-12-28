import { userApi } from './client'
import type { CreatePaymentPayload } from './types'

type GuestAuthInput = {
    email?: string
    order_password?: string
    [key: string]: any
}

function encodeGuestAuthorization(email: string, orderPassword: string): string {
    const bytes = new TextEncoder().encode(`${email.trim().toLowerCase()}\n${orderPassword.trim()}`)
    let binary = ''
    for (const byte of bytes) {
        binary += String.fromCharCode(byte)
    }
    const token = btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '')
    return `Guest ${token}`
}

function splitGuestAuth(input: GuestAuthInput = {}) {
    const { email = '', order_password = '', ...payload } = input
    return {
        payload,
        headers: {
            Authorization: encodeGuestAuthorization(String(email), String(order_password)),
        },
    }
}

function withGuestAuth(input: GuestAuthInput, options: Record<string, any> = {}) {
    const { payload, headers } = splitGuestAuth(input)
    return {
        payload,
        options: {
            ...options,
            headers: { ...(options.headers || {}), ...headers },
        },
    }
}

export const userOrderAPI = {
    preview: (data: any) => userApi.post('/orders/preview', data),
    getPaymentChannels: (data: any) => userApi.post('/order/payment-channels', data),
    create: (data: any) => userApi.post('/orders', data),
    createAndPay: (data: any) => userApi.post('/orders/create-and-pay', data),
    list: (params?: any) => userApi.get('/orders', { params }),
    stats: (params?: any) => userApi.get('/orders/stats', { params }),
    detail: (orderNo: string, options?: any) => userApi.get(`/orders/${encodeURIComponent(orderNo)}`, options),
    cancel: (orderNo: string) => userApi.post(`/orders/${encodeURIComponent(orderNo)}/cancel`),
    downloadFulfillment: (orderNo: string) => userApi.get(`/orders/${encodeURIComponent(orderNo)}/fulfillment/download`, { blob: true }),
}

export interface GuestLookupResult {
    order_no: string
    status: string
    total_amount: number
    currency: string
    created_at?: string
    paid_at?: string
    items?: Array<{ title: string; quantity: number; total_price: number }>
    fulfillments?: Array<{ payload?: any; delivered_at?: string; status?: string }>
}

export const guestOrderAPI = {
    preview: (data: any) => userApi.post('/guest/orders/preview', data),
    // 订单号 + 手机号后四位查询。走 /guest/orders/lookup，避免生产 nginx
    // 把 /guest/lookup 转到只返回摘要字段的独立查询服务，导致详情页没有商品名和价格。
    lookup: (orderNo: string, last4: string) =>
        userApi.get('/guest/orders/lookup', {
            params: { order_no: orderNo.trim(), last4: last4.trim() },
            silentBusinessError: true,
        }),
    create: (data: any) => userApi.post('/guest/orders', data),
    // guest order payment channels; auth = order_no + phone last4
    getPaymentChannels: (orderNo: string, last4: string) =>
        userApi.post('/guest/order/payment-channels', {
            order_no: orderNo.trim(),
            last4: last4.trim(),
        }),
    createAndPay: (data: any) => userApi.post('/guest/orders/create-and-pay', data),
    list: (params: GuestAuthInput) => {
        const request = withGuestAuth(params)
        return userApi.get('/guest/orders', { ...request.options, params: request.payload })
    },
    detail: (orderNo: string, params: GuestAuthInput, options?: any) => {
        const request = withGuestAuth(params, options)
        return userApi.get(`/guest/orders/${encodeURIComponent(orderNo)}`, { ...request.options, params: request.payload })
    },
    downloadFulfillment: (orderNo: string, params: GuestAuthInput) => {
        const request = withGuestAuth(params, { blob: true })
        return userApi.get(`/guest/orders/${encodeURIComponent(orderNo)}/fulfillment/download`, { ...request.options, params: request.payload })
    },
    // 游客支付鉴权改用「订单号 + 手机号后四位」：游客订单密码已下线，
    // 前台不再持有邮箱 + 订单密码凭据，服务端改校验订单里填写的手机号后四位。
    createPayment: (data: GuestAuthInput) => {
        const { last4 = '', ...payload } = data
        return userApi.post('/guest/payments', { ...payload, last4: String(last4).trim() })
    },
    capturePayment: (id: number, data: GuestAuthInput) => {
        const { last4 = '' } = data
        return userApi.post(`/guest/payments/${id}/capture`, undefined, {
            params: { last4: String(last4).trim() },
        })
    },
    latestPayment: (params: GuestAuthInput) => {
        const { last4 = '', ...payload } = params
        return userApi.get('/guest/payments/latest', {
            params: { ...payload, last4: String(last4).trim() },
            silentBusinessError: true,
        })
    },
}

export const paymentAPI = {
    create: (data: CreatePaymentPayload) => userApi.post('/payments', data),
    capture: (id: number) => userApi.post(`/payments/${id}/capture`),
    latest: (params: any) => userApi.get('/payments/latest', { params, silentBusinessError: true }),
}
