type OrderLike = {
  items?: unknown[] | null
  children?: Array<{ items?: unknown[] | null } | null> | null
}

const hasItems = (items: unknown): boolean => Array.isArray(items) && items.length > 0

// 子订单里是否已经列出了商品。父单 items 是子单商品的聚合副本，
// 只有子订单自己带了商品时，才隐藏父单「订单明细」，避免同一商品出现两次。
export const orderChildrenHaveItems = (order: OrderLike | null | undefined): boolean => {
  const children = order?.children
  if (!Array.isArray(children) || children.length === 0) return false
  return children.some((child) => hasItems(child?.items))
}

// 父单商品块是否应该显示。
// 没有子订单时显示父单商品；子订单存在但 items 被省略时，父单是唯一还能看到商品的地方。
export const shouldShowParentOrderItems = (order: OrderLike | null | undefined): boolean =>
  !orderChildrenHaveItems(order)
