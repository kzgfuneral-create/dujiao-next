export const commissionOrderNo = (item?: { order_no?: string | null } | null) => {
    const value = String(item?.order_no || '').trim()
    return value || '-'
}

export const formatAffiliateConversionRate = (
    clicks: number,
    orders: number,
    unavailableLabel: string,
) => {
    const clickCount = Number(clicks)
    const orderCount = Number(orders)
    if (!Number.isFinite(clickCount) || clickCount <= 0) {
        return unavailableLabel
    }
    const safeOrders = Number.isFinite(orderCount) && orderCount > 0 ? orderCount : 0
    const value = (safeOrders / clickCount) * 100
    return `${(Math.round(value * 100) / 100).toFixed(2)}%`
}
