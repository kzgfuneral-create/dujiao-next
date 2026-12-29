package productdomain

import (
	"strings"

	"github.com/dujiao-next/internal/constants"
)

func hasMultipleActiveSKUs(product *Product) bool {
	if product == nil || len(product.SKUs) == 0 {
		return false
	}
	activeCount := 0
	for i := range product.SKUs {
		if !product.SKUs[i].IsActive {
			continue
		}
		activeCount++
		if activeCount > 1 {
			return true
		}
	}
	return false
}

// ManualSKUAvailable 返回 SKU 当前可用于规则判断的手工库存；无限库存映射为最大 int。
func ManualSKUAvailable(sku *ProductSKU) int {
	if sku == nil {
		return 0
	}
	total := NormalizeManualStockTotal(sku.ManualStockTotal)
	if total == constants.ManualStockUnlimited {
		return int(^uint(0) >> 1)
	}
	if total < 0 {
		return 0
	}
	return total
}

// NormalizeManualStockTotal 把历史数据里的「近似无限」占位值归一为不限量语义。
//
// 后台过去允许把人工库存写成 99999 来表示「近似无限」。它是一个有限数字：
// 预占/消耗 SQL 会真的把它减下去，等于给顾客一个虚假的库存上限。
// -1 才是系统定义的「不限量」语义，因此这里统一归一。
func NormalizeManualStockTotal(value int) int {
	if value == constants.ManualStockSentinelLarge {
		return constants.ManualStockUnlimited
	}
	return value
}

// ShouldEnforceManualSKUStock 判断当前 SKU 是否需要执行手工库存约束。
func ShouldEnforceManualSKUStock(product *Product, sku *ProductSKU) bool {
	if product == nil || sku == nil {
		return false
	}
	total := NormalizeManualStockTotal(sku.ManualStockTotal)
	if total == constants.ManualStockUnlimited {
		return false
	}
	if total >= 0 {
		return true
	}
	if strings.ToUpper(strings.TrimSpace(sku.SKUCode)) != DefaultSKUCode {
		return true
	}
	return hasMultipleActiveSKUs(product)
}
