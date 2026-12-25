package gormstore

import (
	"testing"
	"time"

	orderdomain "github.com/dujiao-next/internal/modules/order/domain"

	"github.com/dujiao-next/internal/constants"
	"github.com/dujiao-next/internal/shared/money"

	"github.com/shopspring/decimal"
)

func TestGetOverviewUsesOrderCreationWindowForPaidGMV(t *testing.T) {
	repo, db := setupDashboardRepositoryTest(t)
	now := time.Now().UTC().Truncate(time.Second)

	paidOutsideWindow := now.Add(24 * time.Hour)
	inWindowOrder := &orderdomain.Order{
		OrderNo:        "DJ-GMV-IN-WINDOW",
		UserID:         1,
		Status:         constants.OrderStatusPaid,
		Currency:       "CNY",
		OriginalAmount: money.FromDecimal(decimal.NewFromInt(100)),
		DiscountAmount: money.FromDecimal(decimal.Zero),
		TotalAmount:    money.FromDecimal(decimal.NewFromInt(100)),
		CreatedAt:      now,
		PaidAt:         &paidOutsideWindow,
	}
	if err := db.Create(inWindowOrder).Error; err != nil {
		t.Fatalf("create in-window order failed: %v", err)
	}

	paidInsideWindow := now
	outOfWindowOrder := &orderdomain.Order{
		OrderNo:        "DJ-GMV-OUT-WINDOW",
		UserID:         1,
		Status:         constants.OrderStatusPaid,
		Currency:       "CNY",
		OriginalAmount: money.FromDecimal(decimal.NewFromInt(60)),
		DiscountAmount: money.FromDecimal(decimal.Zero),
		TotalAmount:    money.FromDecimal(decimal.NewFromInt(60)),
		CreatedAt:      now.Add(-48 * time.Hour),
		PaidAt:         &paidInsideWindow,
	}
	if err := db.Create(outOfWindowOrder).Error; err != nil {
		t.Fatalf("create out-of-window order failed: %v", err)
	}

	deletedAt := now.Add(time.Minute)
	deletedInWindowOrder := &orderdomain.Order{
		OrderNo:        "DJ-GMV-DELETED-IN-WINDOW",
		UserID:         1,
		Status:         constants.OrderStatusPaid,
		Currency:       "CNY",
		OriginalAmount: money.FromDecimal(decimal.NewFromInt(999)),
		DiscountAmount: money.FromDecimal(decimal.Zero),
		TotalAmount:    money.FromDecimal(decimal.NewFromInt(999)),
		CreatedAt:      now,
		PaidAt:         &paidInsideWindow,
		DeletedAt:      &deletedAt,
	}
	if err := db.Create(deletedInWindowOrder).Error; err != nil {
		t.Fatalf("create deleted in-window order failed: %v", err)
	}

	overview, err := repo.GetOverview(now.Add(-time.Hour), now.Add(time.Hour))
	if err != nil {
		t.Fatalf("get overview failed: %v", err)
	}
	if overview.GMVPaid != 100 {
		t.Fatalf("gmv paid want 100 got %.2f", overview.GMVPaid)
	}
}

func TestGetOverviewCountsDeliveredAndCompletedAsCompletedOrders(t *testing.T) {
	repo, db := setupDashboardRepositoryTest(t)
	now := time.Now().UTC().Truncate(time.Second)

	newOrder := func(orderNo, status string, parentID *uint) *orderdomain.Order {
		order := &orderdomain.Order{
			OrderNo:        orderNo,
			UserID:         1,
			ParentID:       parentID,
			Status:         status,
			Currency:       "CNY",
			OriginalAmount: money.FromDecimal(decimal.NewFromInt(100)),
			DiscountAmount: money.FromDecimal(decimal.Zero),
			TotalAmount:    money.FromDecimal(decimal.NewFromInt(100)),
			CreatedAt:      now,
			UpdatedAt:      now,
		}
		if err := db.Create(order).Error; err != nil {
			t.Fatalf("create order %s failed: %v", orderNo, err)
		}
		return order
	}

	newOrder("DJ-COMPLETED-DELIVERED", constants.OrderStatusDelivered, nil)
	newOrder("DJ-COMPLETED-LEGACY", constants.OrderStatusCompleted, nil)
	newOrder("DJ-COMPLETED-PAID", constants.OrderStatusPaid, nil)
	parent := newOrder("DJ-COMPLETED-PARENT", constants.OrderStatusPaid, nil)
	newOrder("DJ-COMPLETED-CHILD", constants.OrderStatusDelivered, &parent.ID)

	overview, err := repo.GetOverview(now.Add(-time.Hour), now.Add(time.Hour))
	if err != nil {
		t.Fatalf("get overview failed: %v", err)
	}
	if overview.CompletedOrders != 2 {
		t.Fatalf("completed orders want 2 got %d", overview.CompletedOrders)
	}
	if overview.PaidOrders != 4 {
		t.Fatalf("paid orders want 4 got %d", overview.PaidOrders)
	}
}
