import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { CartItem } from './cart'

const BUY_NOW_STORAGE_KEY = 'buy_now_item'

// 立即购买商品必须落到 localStorage：
// 切语言会触发语言包懒加载与路由重渲染，只存在内存里的商品会随之丢失，
// 结算页于是显示 "Your cart is empty"，刷新后依然为空。
const loadPersistedItem = (): CartItem | null => {
    try {
        const raw = localStorage.getItem(BUY_NOW_STORAGE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object') return null
        const productId = Number((parsed as any).productId)
        if (!Number.isFinite(productId) || productId <= 0) return null
        return parsed as CartItem
    } catch {
        return null
    }
}

export const useBuyNowStore = defineStore('buyNow', () => {
    const item = ref<CartItem | null>(loadPersistedItem())

    const hasItem = computed(() => item.value !== null)

    const setItem = (newItem: CartItem) => {
        item.value = { ...newItem }
        try {
            localStorage.setItem(BUY_NOW_STORAGE_KEY, JSON.stringify(item.value))
        } catch {
            // 隐私模式下 localStorage 不可用时忽略，内存态仍然有效
        }
    }

    const clear = () => {
        item.value = null
        try {
            localStorage.removeItem(BUY_NOW_STORAGE_KEY)
        } catch {
            // 同上，忽略存储异常
        }
    }

    return {
        item,
        hasItem,
        setItem,
        clear,
    }
})
