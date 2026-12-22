package application_test

import (
	"fmt"
	"testing"
	"time"

	cardsecretdomain "github.com/dujiao-next/internal/modules/cardsecret/domain"
	productdomain "github.com/dujiao-next/internal/modules/catalog/product/domain"
	fulfillmentdomain "github.com/dujiao-next/internal/modules/fulfillment/domain"
	refundapp "github.com/dujiao-next/internal/modules/order/application/refund"
	orderdomain "github.com/dujiao-next/internal/modules/order/domain"
	ordergormstore "github.com/dujiao-next/internal/modules/order/infrastructure/gormstore"

	"github.com/dujiao-next/internal/constants"
	"github.com/dujiao-next/internal/shared/jsonmap"
	"github.com/dujiao-next/internal/shared/money"

	"github.com/glebarez/sqlite"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

type refundStockFixture struct {
	db       *gorm.DB
	orderID  uint
	skuID    uint
	product  *productdomain.Product
	sku      *productdomain.ProductSKU
	refunder *refundapp.Service
}

func setupRefundStockFixture(t *testing.T, stockTotal int, stockSold int) *refundStockFixture {
	t.Helper()
	dsn := fmt.Sprintf("file:refund_stock_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	if err := db.AutoMigrate(
		&orderdomain.Order{},
		&orderdomain.OrderItem{},
		&orderdomain.OrderRefundRecord{},
		&fulfillmentdomain.Fulfillment{},
		&productdomain.Product{},
		&productdomain.ProductSKU{},
		&cardsecretdomain.Secret{},
	); err != nil {
		t.Fatalf("auto migrate failed: %v", err)
	}

	product := &productdomain.Product{
		Slug:             "refund-stock-product",
		TitleJSON:        jsonmap.JSON{"zh-CN": "退款库存测试商品"},
		PriceAmount:      money.FromDecimal(decimal.NewFromInt(100)),
		PurchaseType:     "guest",
		FulfillmentType:  constants.FulfillmentTypeManual,
		ManualStockTotal: stockTotal,
		ManualStockSold:  stockSold,
		IsActive:         true,
		CreatedAt:        time.Now(),
		UpdatedAt:        time.Now(),
	}
	if err := db.Create(product).Error; err != nil {
		t.Fatalf("create product failed: %v", err)
	}

	sku := &productdomain.ProductSKU{
		ProductID:        product.ID,
		SKUCode:          "REFUND-STOCK-SKU",
		PriceAmount:      money.FromDecimal(decimal.NewFromInt(100)),
		ManualStockTotal: stockTotal,
		ManualStockSold:  stockSold,
		IsActive:         true,
		CreatedAt:        time.Now(),
		UpdatedAt:        time.Now(),
	}
	if err := db.Create(sku).Error; err != nil {
		t.Fatalf("create sku failed: %v", err)
	}

	now := time.Now()
	paidAt := now.Add(-time.Hour)
	order := &orderdomain.Order{
		OrderNo:          "REFUND-STOCK-001",
		Status:           constants.OrderStatusPaid,
		Currency:         "CNY",
		TotalAmount:      money.FromDecimal(decimal.NewFromInt(100)),
		WalletPaidAmount: money.FromDecimal(decimal.Zero),
		OnlinePaidAmount: money.FromDecimal(decimal.NewFromInt(100)),
		RefundedAmount:   money.FromDecimal(decimal.Zero),
		PaidAt:           &paidAt,
		CreatedAt:        now.Add(-2 * time.Hour),
		UpdatedAt:        now.Add(-2 * time.Hour),
	}
	if err := db.Create(order).Error; err != nil {
		t.Fatalf("create order failed: %v", err)
	}

	item := &orderdomain.OrderItem{
		OrderID:         order.ID,
		ProductID:       product.ID,
		SKUID:           sku.ID,
		TitleJSON:       jsonmap.JSON{"zh-CN": "退款库存测试商品"},
		Quantity:        1,
		UnitPrice:       money.FromDecimal(decimal.NewFromInt(100)),
		TotalPrice:      money.FromDecimal(decimal.NewFromInt(100)),
		FulfillmentType: constants.FulfillmentTypeManual,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	if err := db.Create(item).Error; err != nil {
		t.Fatalf("create order item failed: %v", err)
	}

	orderStore := ordergormstore.New(db, "test-guest-credential-secret-with-32-bytes")

	return &refundStockFixture{
		db:      db,
		orderID: order.ID,
		skuID:   sku.ID,
		product: product,
		sku:     sku,
		refunder: refundapp.New(
			orderStore,
			nil,
			nil,
			nil,
			nil,
			nil,
		),
	}
}

func (f *refundStockFixture) skuStock(t *testing.T) (int, int, int) {
	t.Helper()
	var sku productdomain.ProductSKU
	if err := f.db.First(&sku, f.skuID).Error; err != nil {
		t.Fatalf("reload sku failed: %v", err)
	}
	return sku.ManualStockTotal, sku.ManualStockLocked, sku.ManualStockSold
}

// TestAdminManualRefundRestoresManualStock 验证全额退款会把已售出的手工库存回补为可售库存。
//
// 回归背景：退款事务此前完全没有库存处理，支付时 ConsumeManualStock 把库存从 total
// 转入 sold 后再无恢复路径，导致该商品永久少卖相应数量。
func TestAdminManualRefundRestoresManualStock(t *testing.T) {
	fixture := setupRefundStockFixture(t, 9, 1)

	totalBefore, lockedBefore, soldBefore := fixture.skuStock(t)
	if totalBefore != 9 || soldBefore != 1 {
		t.Fatalf("unexpected initial stock: total=%d locked=%d sold=%d", totalBefore, lockedBefore, soldBefore)
	}

	_, record, err := fixture.refunder.AdminManualRefund(refundapp.AdminManualRefundInput{
		OrderID: fixture.orderID,
		Amount:  money.FromDecimal(decimal.NewFromInt(100)),
	})
	if err != nil {
		t.Fatalf("refund failed: %v", err)
	}
	if record == nil {
		t.Fatal("refund record should be created")
	}

	totalAfter, lockedAfter, soldAfter := fixture.skuStock(t)
	if totalAfter != totalBefore+1 {
		t.Fatalf("stock total should be restored by 1: before=%d after=%d", totalBefore, totalAfter)
	}
	if soldAfter != soldBefore-1 {
		t.Fatalf("stock sold should be decremented by 1: before=%d after=%d", soldBefore, soldAfter)
	}
	if lockedAfter != lockedBefore {
		t.Fatalf("stock locked should not change on refund: before=%d after=%d", lockedBefore, lockedAfter)
	}
}

// TestAdminManualRefundPartialDoesNotRestoreManualStock 验证部分退款不回补库存。
//
// 部分退款没有商品明细，无法确定退掉的是哪几件，按件回补会造成库存错乱。
func TestAdminManualRefundPartialDoesNotRestoreManualStock(t *testing.T) {
	fixture := setupRefundStockFixture(t, 9, 1)

	totalBefore, _, soldBefore := fixture.skuStock(t)

	_, _, err := fixture.refunder.AdminManualRefund(refundapp.AdminManualRefundInput{
		OrderID: fixture.orderID,
		Amount:  money.FromDecimal(decimal.NewFromInt(40)),
	})
	if err != nil {
		t.Fatalf("partial refund failed: %v", err)
	}

	totalAfter, _, soldAfter := fixture.skuStock(t)
	if totalAfter != totalBefore || soldAfter != soldBefore {
		t.Fatalf("partial refund must not restore stock: total %d->%d sold %d->%d",
			totalBefore, totalAfter, soldBefore, soldAfter)
	}
}

// TestAdminManualRefundDeliveredOrderDoesNotRestoreManualStock 验证已交付订单退款不回补库存。
//
// 已交付说明货品已经给到客户，同一份卡密不能回到可售库存，否则会被卖出两次。
func TestAdminManualRefundDeliveredOrderDoesNotRestoreManualStock(t *testing.T) {
	fixture := setupRefundStockFixture(t, 9, 1)

	now := time.Now()
	fulfillment := &fulfillmentdomain.Fulfillment{
		OrderID:     fixture.orderID,
		Type:        constants.FulfillmentTypeManual,
		Status:      constants.FulfillmentStatusDelivered,
		Payload:     "MSISDN: 001\nPIN: 1234",
		DeliveredAt: &now,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err := fixture.db.Create(fulfillment).Error; err != nil {
		t.Fatalf("create fulfillment failed: %v", err)
	}
	if err := fixture.db.Model(&orderdomain.Order{}).Where("id = ?", fixture.orderID).
		Update("status", constants.OrderStatusDelivered).Error; err != nil {
		t.Fatalf("update order status failed: %v", err)
	}

	totalBefore, _, soldBefore := fixture.skuStock(t)

	_, _, err := fixture.refunder.AdminManualRefund(refundapp.AdminManualRefundInput{
		OrderID: fixture.orderID,
		Amount:  money.FromDecimal(decimal.NewFromInt(100)),
	})
	if err != nil {
		t.Fatalf("refund failed: %v", err)
	}

	totalAfter, _, soldAfter := fixture.skuStock(t)
	if totalAfter != totalBefore || soldAfter != soldBefore {
		t.Fatalf("delivered order refund must not restore stock: total %d->%d sold %d->%d",
			totalBefore, totalAfter, soldBefore, soldAfter)
	}
}

// TestAdminManualRefundTwiceDoesNotDoubleRestoreStock 验证重复退款不会重复回补库存。
//
// 退款金额上限保护了 total refunded，但库存回补必须同样幂等，
// 否则两次部分退款后合并成全额时会重复加库存。
func TestAdminManualRefundTwiceDoesNotDoubleRestoreStock(t *testing.T) {
	fixture := setupRefundStockFixture(t, 9, 1)

	totalBefore, _, soldBefore := fixture.skuStock(t)

	if _, _, err := fixture.refunder.AdminManualRefund(refundapp.AdminManualRefundInput{
		OrderID: fixture.orderID,
		Amount:  money.FromDecimal(decimal.NewFromInt(60)),
	}); err != nil {
		t.Fatalf("first refund failed: %v", err)
	}
	// 第二次退款会超过可退金额上限，应被拒绝
	if _, _, err := fixture.refunder.AdminManualRefund(refundapp.AdminManualRefundInput{
		OrderID: fixture.orderID,
		Amount:  money.FromDecimal(decimal.NewFromInt(60)),
	}); err == nil {
		t.Fatal("second refund exceeding refundable amount should fail")
	}

	totalAfter, _, soldAfter := fixture.skuStock(t)
	if totalAfter != totalBefore || soldAfter != soldBefore {
		t.Fatalf("failed refund must not change stock: total %d->%d sold %d->%d",
			totalBefore, totalAfter, soldBefore, soldAfter)
	}
}

// createRefundStockProductAndSKU 造一个带独立 SKU 库存的商品。
func createRefundStockProductAndSKU(t *testing.T, db *gorm.DB, slug string, total int, sold int) (*productdomain.Product, *productdomain.ProductSKU) {
	t.Helper()
	now := time.Now()
	product := &productdomain.Product{
		Slug:             slug,
		TitleJSON:        jsonmap.JSON{"zh-CN": slug},
		PriceAmount:      money.FromDecimal(decimal.NewFromInt(100)),
		PurchaseType:     "guest",
		FulfillmentType:  constants.FulfillmentTypeManual,
		ManualStockTotal: total,
		ManualStockSold:  sold,
		IsActive:         true,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	if err := db.Create(product).Error; err != nil {
		t.Fatalf("create product failed: %v", err)
	}
	sku := &productdomain.ProductSKU{
		ProductID:        product.ID,
		SKUCode:          slug + "-sku",
		PriceAmount:      money.FromDecimal(decimal.NewFromInt(100)),
		ManualStockTotal: total,
		ManualStockSold:  sold,
		IsActive:         true,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	if err := db.Create(sku).Error; err != nil {
		t.Fatalf("create sku failed: %v", err)
	}
	return product, sku
}

// createRefundStockOrder 造一个已支付订单及其商品项。
func createRefundStockOrder(
	t *testing.T,
	db *gorm.DB,
	orderNo string,
	parentID *uint,
	product *productdomain.Product,
	sku *productdomain.ProductSKU,
	fulfillmentType string,
	total decimal.Decimal,
) *orderdomain.Order {
	t.Helper()
	now := time.Now()
	paidAt := now.Add(-time.Hour)
	order := &orderdomain.Order{
		OrderNo:          orderNo,
		ParentID:         parentID,
		Status:           constants.OrderStatusPaid,
		Currency:         "CNY",
		OriginalAmount:   money.FromDecimal(total),
		DiscountAmount:   money.FromDecimal(decimal.Zero),
		TotalAmount:      money.FromDecimal(total),
		WalletPaidAmount: money.FromDecimal(decimal.Zero),
		OnlinePaidAmount: money.FromDecimal(total),
		RefundedAmount:   money.FromDecimal(decimal.Zero),
		PaidAt:           &paidAt,
		CreatedAt:        now.Add(-2 * time.Hour),
		UpdatedAt:        now.Add(-2 * time.Hour),
	}
	if err := db.Create(order).Error; err != nil {
		t.Fatalf("create order failed: %v", err)
	}
	item := &orderdomain.OrderItem{
		OrderID:         order.ID,
		ProductID:       product.ID,
		SKUID:           sku.ID,
		TitleJSON:       jsonmap.JSON{"zh-CN": orderNo},
		UnitPrice:       money.FromDecimal(total),
		CostPrice:       money.FromDecimal(decimal.Zero),
		Quantity:        1,
		TotalPrice:      money.FromDecimal(total),
		FulfillmentType: fulfillmentType,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	if err := db.Create(item).Error; err != nil {
		t.Fatalf("create order item failed: %v", err)
	}
	return order
}

// TestAdminManualRefundReleasesReservedCardSecrets 验证退款会释放自动发货订单占用的卡密。
//
// 回归背景：自动发货订单支付时卡密被占用为 reserved，交付是异步完成的。
// 若管理员在异步交付落地前退款，卡密必须释放回 available，
// 否则卡密永久卡在 reserved，该商品永久少卖。
func TestAdminManualRefundReleasesReservedCardSecrets(t *testing.T) {
	fixture := setupRefundStockFixture(t, 9, 0)

	product, sku := createRefundStockProductAndSKU(t, fixture.db, "refund-auto-card", 5, 0)
	order := createRefundStockOrder(t, fixture.db, "REFUND-AUTO-CARD-001", nil, product, sku,
		constants.FulfillmentTypeAuto, decimal.NewFromInt(100))

	reservedAt := time.Now().Add(-time.Hour)
	secret := &cardsecretdomain.Secret{
		ProductID:  product.ID,
		SKUID:      sku.ID,
		Secret:     "CARD-SECRET-001",
		Status:     cardsecretdomain.StatusReserved,
		OrderID:    &order.ID,
		ReservedAt: &reservedAt,
		CreatedAt:  reservedAt,
		UpdatedAt:  reservedAt,
	}
	if err := fixture.db.Create(secret).Error; err != nil {
		t.Fatalf("create card secret failed: %v", err)
	}

	if _, _, err := fixture.refunder.AdminManualRefund(refundapp.AdminManualRefundInput{
		OrderID: order.ID,
		Amount:  money.FromDecimal(decimal.NewFromInt(100)),
	}); err != nil {
		t.Fatalf("refund failed: %v", err)
	}

	var reloaded cardsecretdomain.Secret
	if err := fixture.db.First(&reloaded, secret.ID).Error; err != nil {
		t.Fatalf("reload card secret failed: %v", err)
	}
	if reloaded.Status != cardsecretdomain.StatusAvailable {
		t.Fatalf("card secret must be released to available, got %s", reloaded.Status)
	}
	if reloaded.OrderID != nil {
		t.Fatalf("card secret order_id must be cleared after release, got %d", *reloaded.OrderID)
	}
}

// TestAdminManualRefundParentDoesNotDoubleRestoreRefundedChildStock 验证父订单退款不会重复回补已退过款的子订单库存。
//
// 回归背景：多商品订单拆成父订单 + 每个商品一个子订单。
// 子订单单独退过款后，父订单再全额退款时若遍历所有子单回补，
// 同一批货品会回到可售库存两次（库存虚增、可重复售卖）。
func TestAdminManualRefundParentDoesNotDoubleRestoreRefundedChildStock(t *testing.T) {
	fixture := setupRefundStockFixture(t, 9, 0)

	productA, skuA := createRefundStockProductAndSKU(t, fixture.db, "refund-parent-a", 9, 1)
	productB, skuB := createRefundStockProductAndSKU(t, fixture.db, "refund-parent-b", 9, 1)

	now := time.Now()
	paidAt := now.Add(-time.Hour)
	parent := &orderdomain.Order{
		OrderNo:          "REFUND-PARENT-001",
		Status:           constants.OrderStatusPaid,
		Currency:         "CNY",
		OriginalAmount:   money.FromDecimal(decimal.NewFromInt(200)),
		DiscountAmount:   money.FromDecimal(decimal.Zero),
		TotalAmount:      money.FromDecimal(decimal.NewFromInt(200)),
		WalletPaidAmount: money.FromDecimal(decimal.Zero),
		OnlinePaidAmount: money.FromDecimal(decimal.NewFromInt(200)),
		RefundedAmount:   money.FromDecimal(decimal.Zero),
		PaidAt:           &paidAt,
		CreatedAt:        now.Add(-2 * time.Hour),
		UpdatedAt:        now.Add(-2 * time.Hour),
	}
	if err := fixture.db.Create(parent).Error; err != nil {
		t.Fatalf("create parent order failed: %v", err)
	}
	childA := createRefundStockOrder(t, fixture.db, "REFUND-PARENT-001-01", &parent.ID, productA, skuA,
		constants.FulfillmentTypeManual, decimal.NewFromInt(100))
	createRefundStockOrder(t, fixture.db, "REFUND-PARENT-001-02", &parent.ID, productB, skuB,
		constants.FulfillmentTypeManual, decimal.NewFromInt(100))

	skuAStock := func() int {
		var sku productdomain.ProductSKU
		if err := fixture.db.First(&sku, skuA.ID).Error; err != nil {
			t.Fatalf("reload sku A failed: %v", err)
		}
		return sku.ManualStockTotal
	}
	skuBStock := func() int {
		var sku productdomain.ProductSKU
		if err := fixture.db.First(&sku, skuB.ID).Error; err != nil {
			t.Fatalf("reload sku B failed: %v", err)
		}
		return sku.ManualStockTotal
	}

	// 先单独全额退子订单 A：其库存应回补一次。
	if _, _, err := fixture.refunder.AdminManualRefund(refundapp.AdminManualRefundInput{
		OrderID: childA.ID,
		Amount:  money.FromDecimal(decimal.NewFromInt(100)),
	}); err != nil {
		t.Fatalf("child refund failed: %v", err)
	}
	skuATotalAfterChild := skuAStock()
	if skuATotalAfterChild != 10 {
		t.Fatalf("child refund should restore sku A stock to 10, got %d", skuATotalAfterChild)
	}

	// 再全额退父订单：子订单 A 已退过款，不能再回补；子订单 B 应正常回补。
	if _, _, err := fixture.refunder.AdminManualRefund(refundapp.AdminManualRefundInput{
		OrderID: parent.ID,
		Amount:  money.FromDecimal(decimal.NewFromInt(100)),
	}); err != nil {
		t.Fatalf("parent refund failed: %v", err)
	}

	if got := skuAStock(); got != skuATotalAfterChild {
		t.Fatalf("already refunded child stock must not be restored again: %d -> %d", skuATotalAfterChild, got)
	}
	if got := skuBStock(); got != 10 {
		t.Fatalf("parent refund should restore sku B stock to 10, got %d", got)
	}
}
