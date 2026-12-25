import type { PublicCategory } from './category'

/**
 * 商品中心桌面分类只展示在售地区：香港、英国及欧洲、美国。
 *
 * 仅做展示层过滤，不改动商品、库存、订单或用户数据：
 * 未在名单内的分类（如泰国、韩国、日本）不出现在分类导航里，
 * 接口返回的商品与分类数据本身保持不变。
 */
export const STOREFRONT_CATEGORY_IDS: number[] = [2, 6, 15]

export const isStorefrontCategory = (categoryId: number): boolean => {
  return STOREFRONT_CATEGORY_IDS.includes(categoryId)
}

/** 过滤出允许展示的分类，保持原始顺序，不修改入参。 */
export const filterStorefrontCategories = (categories: PublicCategory[]): PublicCategory[] => {
  if (!Array.isArray(categories) || categories.length === 0) return []
  return categories.filter((category) => {
    const id = Number(category?.id)
    if (!Number.isFinite(id) || id <= 0) return false
    return isStorefrontCategory(id)
  })
}
