package catalog

import (
	"strings"

	"github.com/dujiao-next/internal/constants"
)

const (
	StorefrontLowStockThreshold int64 = 5
	UpstreamLowStockThreshold   int64 = 20
)

// StockPolicy 描述特定消费上下文如何把可用数量映射为库存状态。
// Public 与 Channel 属于店面消费上下文；Upstream API 保留更宽的低库存预警窗口。
type StockPolicy struct {
	LowStockThreshold int64
}

// StorefrontStockPolicy 返回 Public/Channel 使用的库存策略值。
func StorefrontStockPolicy() StockPolicy {
	return StockPolicy{LowStockThreshold: StorefrontLowStockThreshold}
}

// UpstreamStockPolicy 返回 Upstream API 使用的库存策略值。
func UpstreamStockPolicy() StockPolicy {
	return StockPolicy{LowStockThreshold: UpstreamLowStockThreshold}
}

// Status 根据可用数量计算库存状态。负数表示无限库存。
func (policy StockPolicy) Status(quantity int64) string {
	threshold := policy.LowStockThreshold
	if threshold < 0 {
		threshold = 0
	}
	switch {
	case quantity < 0:
		return constants.ProductStockStatusUnlimited
	case quantity == 0:
		return constants.ProductStockStatusOutOfStock
	case quantity <= threshold:
		return constants.ProductStockStatusLowStock
	default:
		return constants.ProductStockStatusInStock
	}
}

// NormalizeStatus 优先保留调用方已经解析出的有效状态；负库存始终归一为无限库存。
func (policy StockPolicy) NormalizeStatus(status string, quantity int64) string {
	if quantity < 0 {
		return constants.ProductStockStatusUnlimited
	}
	switch strings.TrimSpace(status) {
	case constants.ProductStockStatusUnlimited:
		return constants.ProductStockStatusUnlimited
	case constants.ProductStockStatusOutOfStock:
		return constants.ProductStockStatusOutOfStock
	case constants.ProductStockStatusLowStock:
		return constants.ProductStockStatusLowStock
	case constants.ProductStockStatusInStock:
		return constants.ProductStockStatusInStock
	default:
		return policy.Status(quantity)
	}
}

// StockDisplay 是跨 Public/Channel 共用的库存展示决策。
type StockDisplay struct {
	Mode           string
	Status         string
	Display        string
	RangeMin       *int
	RangeMax       *int
	QuantityHidden bool
}

// Display 根据展示模式、库存状态和真实数量构建展示元数据。
func (policy StockPolicy) Display(mode, status string, quantity int64) StockDisplay {
	normalizedMode := NormalizeStockDisplayMode(mode)
	normalizedStatus := policy.NormalizeStatus(status, quantity)
	view := StockDisplay{
		Mode:           normalizedMode,
		Status:         normalizedStatus,
		Display:        normalizedStatus,
		QuantityHidden: normalizedMode != constants.ProductStockDisplayExact,
	}

	switch normalizedMode {
	case constants.ProductStockDisplayRange:
		if normalizedStatus == constants.ProductStockStatusInStock || normalizedStatus == constants.ProductStockStatusLowStock {
			view.Display, view.RangeMin, view.RangeMax = StockRange(quantity)
		}
	case constants.ProductStockDisplayHidden:
		if normalizedStatus == constants.ProductStockStatusInStock || normalizedStatus == constants.ProductStockStatusLowStock {
			view.Display = constants.ProductStockDisplayHidden
		}
	case constants.ProductStockDisplayExact:
		view.Display = constants.ProductStockDisplayExact
	}
	return view
}

// NormalizeStockDisplayMode 把未知展示模式回退为精确库存。
func NormalizeStockDisplayMode(raw string) string {
	switch strings.TrimSpace(raw) {
	case constants.ProductStockDisplayStatus:
		return constants.ProductStockDisplayStatus
	case constants.ProductStockDisplayRange:
		return constants.ProductStockDisplayRange
	case constants.ProductStockDisplayHidden:
		return constants.ProductStockDisplayHidden
	default:
		return constants.ProductStockDisplayExact
	}
}

// StockRange 把正库存映射到稳定的公开区间。
func StockRange(quantity int64) (string, *int, *int) {
	switch {
	case quantity <= 5:
		min, max := 1, 5
		return constants.ProductStockDisplayRange1To5, &min, &max
	case quantity <= 20:
		min, max := 6, 20
		return constants.ProductStockDisplayRange6To20, &min, &max
	case quantity <= 50:
		min, max := 21, 50
		return constants.ProductStockDisplayRange21To50, &min, &max
	case quantity <= 100:
		min, max := 51, 100
		return constants.ProductStockDisplayRange51To100, &min, &max
	default:
		min := 100
		return constants.ProductStockDisplayRange100Plus, &min, nil
	}
}

// StockQuantity 按交付类型选择已经计算完成的可用库存。
func StockQuantity(fulfillmentType string, autoStockAvailable int64, manualStockAvailable int) int64 {
	if strings.TrimSpace(fulfillmentType) == constants.FulfillmentTypeAuto {
		return autoStockAvailable
	}
	return int64(manualStockAvailable)
}

// MaskStockInt 在非精确展示模式中隐藏真实库存数量，同时保留售罄/有货/无限语义。
func MaskStockInt(mode string, value int) int {
	if NormalizeStockDisplayMode(mode) == constants.ProductStockDisplayExact {
		return value
	}
	switch {
	case value == constants.ManualStockUnlimited:
		return constants.ManualStockUnlimited
	case value <= 0:
		return 0
	default:
		return 1
	}
}

// MaskStockInt64 是 int64 库存的隐藏版本。
func MaskStockInt64(mode string, value int64) int64 {
	if NormalizeStockDisplayMode(mode) == constants.ProductStockDisplayExact {
		return value
	}
	switch {
	case value == int64(constants.ManualStockUnlimited):
		return int64(constants.ManualStockUnlimited)
	case value <= 0:
		return 0
	default:
		return 1
	}
}

// MaskSoldCount 避免非精确库存模式通过已售数量反推出真实库存。
func MaskSoldCount(mode string, value int) int {
	if NormalizeStockDisplayMode(mode) == constants.ProductStockDisplayExact {
		return value
	}
	return 0
}

// NormalizeManualStockTotal 把历史数据里的「近似无限」占位值归一为不限量语义。
//
// 后台过去允许把人工库存写成 99999 来表示「近似无限」。它是一个有限数字：
// 公开接口会把它当作真实可售上限下发（purchase_limit=99999），
// 预占/消耗 SQL 也会真的把它减下去，等于给顾客一个虚假的库存上限。
// -1 才是系统定义的「不限量」语义，因此这里统一归一。
func NormalizeManualStockTotal(value int) int {
	if value == constants.ManualStockSentinelLarge {
		return constants.ManualStockUnlimited
	}
	return value
}

// PurchaseLimit 表示单个 SKU 在当前订单中允许购买的最大数量。
//
// 该值与展示用的库存数量是两件事：展示数量在 status/range/hidden 模式下会被
// 掩码（甚至置零），但下单仍必须按真实可售库存限制数量，否则前端可以提交
// 远超真实库存的数量。这里返回真实可售数量：-1 表示不限量，0 表示售罄。
func PurchaseLimit(fulfillmentType string, autoStockAvailable int64, manualStockTotal int) int {
	if strings.TrimSpace(fulfillmentType) == constants.FulfillmentTypeAuto {
		if autoStockAvailable < 0 {
			return constants.ManualStockUnlimited
		}
		if autoStockAvailable > int64(^uint(0)>>1) {
			return int(^uint(0) >> 1)
		}
		return int(autoStockAvailable)
	}
	manualStockTotal = NormalizeManualStockTotal(manualStockTotal)
	if manualStockTotal == constants.ManualStockUnlimited {
		return constants.ManualStockUnlimited
	}
	if manualStockTotal < 0 {
		return 0
	}
	return manualStockTotal
}
