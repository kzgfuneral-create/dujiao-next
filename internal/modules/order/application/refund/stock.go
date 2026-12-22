package refund

import (
	"github.com/dujiao-next/internal/constants"
	orderapp "github.com/dujiao-next/internal/modules/order/application"
	ordercontract "github.com/dujiao-next/internal/modules/order/contract"
	orderdomain "github.com/dujiao-next/internal/modules/order/domain"

	"github.com/shopspring/decimal"
)

// refundStockUnit 表示需要独立判断是否回补库存的最小订单单元。
//
// 多商品订单会拆成「父订单 + 每个商品一个子订单」，商品明细挂在子订单上。
// 退款可能落在父订单上，也可能直接落在某个子订单上，
// 因此每个子订单都必须单独判断「是否已退过」「是否已交付」，
// 否则会出现重复回补（子单退过、父单再退时二次回补）或漏回补。
type refundStockUnit struct {
	orderID   uint
	items     []orderdomain.OrderItem
	refunded  decimal.Decimal
	total     decimal.Decimal
	status    string
	delivered bool
}

// collectRefundStockUnits 收集需要独立判断回补的订单单元。
//
// 父订单的商品明细为空，实际明细都在子订单上，因此以子订单为回补单元。
func collectRefundStockUnits(order *orderdomain.Order) []*refundStockUnit {
	if order == nil {
		return nil
	}
	if len(order.Children) > 0 {
		units := make([]*refundStockUnit, 0, len(order.Children))
		for i := range order.Children {
			child := &order.Children[i]
			units = append(units, &refundStockUnit{
				orderID:  child.ID,
				items:    child.Items,
				refunded: child.RefundedAmount.Decimal.Round(2),
				total:    child.TotalAmount.Decimal.Round(2),
				status:   child.Status,
			})
		}
		return units
	}
	return []*refundStockUnit{{
		orderID:  order.ID,
		items:    order.Items,
		refunded: order.RefundedAmount.Decimal.Round(2),
		total:    order.TotalAmount.Decimal.Round(2),
		status:   order.Status,
	}}
}

// shouldRestoreStockForUnit 判断某个订单单元是否应回补库存。
//
// 前提：
//  1. 本次是全额退款。部分退款没有商品明细，无法确定退掉的是哪几件，
//     按件回补会造成库存错乱，因此部分退款不回补库存。
//  2. 该单元尚未退过款。子单已单独退过时，父单退款不能再把它回补一遍，
//     否则同一批货品会回到可售库存两次（库存虚增、可重复售卖）。
//  3. 该单元尚未交付。已交付说明货品（卡密/账号）已经给到客户，
//     此时退款是资金层面的退单，同一份货品不能再回到可售库存，
//     否则同一份卡密会被卖出两次。
func shouldRestoreStockForUnit(unit *refundStockUnit, markRefunded bool) bool {
	if unit == nil || !markRefunded {
		return false
	}
	if unit.total.GreaterThan(decimal.Zero) && unit.refunded.GreaterThanOrEqual(unit.total) {
		return false
	}
	switch unit.status {
	case constants.OrderStatusDelivered, constants.OrderStatusCompleted:
		return false
	}
	return true
}

// unitFulfillmentDelivered 判断单个订单单元是否已经交付。
func unitFulfillmentDelivered(tx ordercontract.Transaction, orderID uint) (bool, error) {
	if tx == nil || orderID == 0 {
		return false, nil
	}
	record, err := tx.Fulfillments().GetByOrderID(orderID)
	if err != nil {
		return false, err
	}
	return record != nil && record.Status == constants.FulfillmentStatusDelivered, nil
}

// restoreStockOnRefund 在退款事务内回补库存。
//
// 两种库存机制都要处理，缺一个该商品就会永久少卖：
//
//  1. 手工库存（fulfillment_type=manual）：支付时 ConsumeManualStockByItems
//     把库存从 total 转入 sold，退款时必须把 total 加回并同步扣减 sold。
//  2. 自动发货卡密（fulfillment_type=auto）：支付时卡密被占用为 reserved，
//     交付是异步完成的。若在交付落地前退款，卡密必须释放回可售状态。
//
// 已交付的单元一律跳过：货品已经给到客户，不能再回到可售库存。
func restoreStockOnRefund(tx ordercontract.Transaction, units []*refundStockUnit, markRefunded bool) error {
	if tx == nil {
		return nil
	}
	productRepo := tx.Products()
	productSKURepo := tx.ProductSKUs()
	secretRepo := tx.CardSecrets()

	for _, unit := range units {
		if !shouldRestoreStockForUnit(unit, markRefunded) {
			continue
		}
		if unit.delivered {
			continue
		}
		if len(unit.items) > 0 {
			if err := orderapp.RestoreManualStockByItems(productRepo, productSKURepo, unit.items); err != nil {
				return err
			}
		}
		// 释放自动发货卡密。已交付的卡密状态是 used，
		// ReleaseByOrder 只处理 reserved，因此不会误释放已交付的卡密。
		if unit.orderID != 0 {
			if _, err := secretRepo.ReleaseByOrder(unit.orderID); err != nil {
				return err
			}
		}
	}
	return nil
}

// maybeRestoreStockOnRefund 在退款事务内按条件回补库存。
//
// markRefunded 表示本次退款后订单被全额退回；
// 只有全额退款且货品尚未交付时才回补库存。
func maybeRestoreStockOnRefund(tx ordercontract.Transaction, order *orderdomain.Order, markRefunded bool) error {
	if order == nil || !markRefunded {
		return nil
	}
	units := collectRefundStockUnits(order)
	for _, unit := range units {
		delivered, err := unitFulfillmentDelivered(tx, unit.orderID)
		if err != nil {
			return err
		}
		unit.delivered = delivered
	}
	return restoreStockOnRefund(tx, units, markRefunded)
}
