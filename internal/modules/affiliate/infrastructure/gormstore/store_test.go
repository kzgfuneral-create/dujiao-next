package gormstore

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/dujiao-next/internal/constants"
	affiliatecontract "github.com/dujiao-next/internal/modules/affiliate/contract"
	affiliatedomain "github.com/dujiao-next/internal/modules/affiliate/domain"
	userdomain "github.com/dujiao-next/internal/modules/identity/user/domain"
	orderdomain "github.com/dujiao-next/internal/modules/order/domain"
	"github.com/dujiao-next/internal/shared/money"

	"github.com/glebarez/sqlite"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

func openTestStore(t *testing.T) (*Store, *gorm.DB) {
	t.Helper()
	dsn := fmt.Sprintf("file:affiliate_store_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(
		&userdomain.User{},
		&orderdomain.Order{},
		&affiliatedomain.Profile{},
		&affiliatedomain.Click{},
		&affiliatedomain.Commission{},
		&affiliatedomain.WithdrawRequest{},
	); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return New(db), db
}

func createTestProfile(t *testing.T, store *Store, userID uint, code string) *affiliatedomain.Profile {
	t.Helper()
	profile := &affiliatedomain.Profile{
		UserID: userID, AffiliateCode: code, Status: constants.AffiliateProfileStatusActive,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}
	if err := store.CreateProfile(profile); err != nil {
		t.Fatalf("create profile: %v", err)
	}
	return profile
}

func TestStoreExcludesSoftDeletedAffiliateRows(t *testing.T) {
	store, db := openTestStore(t)
	user := &userdomain.User{Email: "affiliate-store@example.com", PasswordHash: "x", DisplayName: "affiliate", Status: constants.UserStatusActive}
	if err := db.Create(user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	profile := createTestProfile(t, store, user.ID, "AFFSTORE")
	commission := &affiliatedomain.Commission{
		AffiliateProfileID: profile.ID,
		OrderID:            10,
		CommissionType:     constants.AffiliateCommissionTypeOrder,
		CommissionAmount:   money.FromDecimal(decimal.NewFromInt(12)),
		Status:             constants.AffiliateCommissionStatusAvailable,
	}
	if err := store.CreateCommission(commission); err != nil {
		t.Fatalf("create commission: %v", err)
	}
	request := &affiliatedomain.WithdrawRequest{
		AffiliateProfileID: profile.ID,
		Amount:             money.FromDecimal(decimal.NewFromInt(5)),
		Channel:            "usdt",
		Account:            "T-address",
		Status:             constants.AffiliateWithdrawStatusPendingReview,
	}
	if err := store.CreateWithdraw(request); err != nil {
		t.Fatalf("create withdraw: %v", err)
	}

	deletedAt := time.Now()
	for _, target := range []struct {
		model interface{}
		id    uint
	}{
		{model: &affiliatedomain.Profile{}, id: profile.ID},
		{model: &affiliatedomain.Commission{}, id: commission.ID},
		{model: &affiliatedomain.WithdrawRequest{}, id: request.ID},
	} {
		if err := db.Model(target.model).Where("id = ?", target.id).Update("deleted_at", deletedAt).Error; err != nil {
			t.Fatalf("mark deleted: %v", err)
		}
	}

	if row, err := store.GetProfileByID(profile.ID); err != nil || row != nil {
		t.Fatalf("deleted profile leaked through GetProfileByID: row=%+v err=%v", row, err)
	}
	profiles, total, err := store.ListProfiles(affiliatecontract.ProfileListFilter{Page: 1, PageSize: 20})
	if err != nil || total != 0 || len(profiles) != 0 {
		t.Fatalf("deleted profile leaked through ListProfiles: total=%d rows=%d err=%v", total, len(profiles), err)
	}
	if row, err := store.GetCommissionByOrderAndProfile(commission.OrderID, profile.ID, commission.CommissionType); err != nil || row != nil {
		t.Fatalf("deleted commission leaked: row=%+v err=%v", row, err)
	}
	commissions, total, err := store.ListCommissions(affiliatecontract.CommissionListFilter{Page: 1, PageSize: 20})
	if err != nil || total != 0 || len(commissions) != 0 {
		t.Fatalf("deleted commission leaked through list: total=%d rows=%d err=%v", total, len(commissions), err)
	}
	if row, err := store.GetWithdrawByID(request.ID); err != nil || row != nil {
		t.Fatalf("deleted withdraw leaked: row=%+v err=%v", row, err)
	}
}

func TestStoreDoesNotPreloadSoftDeletedCommissionOrder(t *testing.T) {
	store, db := openTestStore(t)
	user := &userdomain.User{Email: "affiliate-deleted-order@example.com", PasswordHash: "x", Status: constants.UserStatusActive}
	if err := db.Create(user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	profile := createTestProfile(t, store, user.ID, "AFFDELETEDORDER")
	order := &orderdomain.Order{
		OrderNo:  "AFF-DELETED-ORDER",
		Status:   constants.OrderStatusPaid,
		Currency: "USD",
	}
	if err := db.Create(order).Error; err != nil {
		t.Fatalf("create order: %v", err)
	}
	commission := &affiliatedomain.Commission{
		AffiliateProfileID: profile.ID,
		OrderID:            order.ID,
		CommissionType:     constants.AffiliateCommissionTypeOrder,
		CommissionAmount:   money.FromDecimal(decimal.NewFromInt(12)),
		Status:             constants.AffiliateCommissionStatusAvailable,
	}
	if err := store.CreateCommission(commission); err != nil {
		t.Fatalf("create commission: %v", err)
	}
	deletedAt := time.Now()
	if err := db.Model(order).Update("deleted_at", &deletedAt).Error; err != nil {
		t.Fatalf("soft delete order: %v", err)
	}

	rows, total, err := store.ListCommissions(affiliatecontract.CommissionListFilter{
		Page:     1,
		PageSize: 20,
		OrderID:  order.ID,
	})
	if err != nil {
		t.Fatalf("list commissions: %v", err)
	}
	if total != 1 || len(rows) != 1 {
		t.Fatalf("expected commission to remain visible, total=%d rows=%d", total, len(rows))
	}
	if rows[0].Order.ID != 0 {
		t.Fatalf("soft-deleted order leaked through preload: %+v", rows[0].Order)
	}
}

func TestStoreWithinTransactionRollsBack(t *testing.T) {
	store, db := openTestStore(t)
	wantErr := errors.New("rollback")
	err := store.WithinTransaction(func(tx affiliatecontract.Store) error {
		if err := tx.CreateProfile(&affiliatedomain.Profile{
			UserID: 99, AffiliateCode: "AFFROLLBACK", Status: constants.AffiliateProfileStatusActive,
		}); err != nil {
			return err
		}
		return wantErr
	})
	if !errors.Is(err, wantErr) {
		t.Fatalf("expected rollback error, got %v", err)
	}
	var count int64
	if err := db.Model(&affiliatedomain.Profile{}).Where("affiliate_code = ?", "AFFROLLBACK").Count(&count).Error; err != nil {
		t.Fatalf("count profiles: %v", err)
	}
	if count != 0 {
		t.Fatalf("transaction committed %d profile rows", count)
	}
}

// TestMarkPendingCommissionsAvailableHandlesMixedTimestampFormats 锁定确认期到期判定。
//
// confirm_at 是 TEXT 列，历史数据存在多种时间格式混存：
//   - GORM 写入的空格分隔："2026-12-25 06:16:39.639276991+08:00"
//   - 外部脚本写入的 ISO-T 分隔："2026-12-25T06:16:39.639276991+08:00"
//
// 若用字符串比较，'T'(0x54) > ' '(0x20)，ISO-T 行永远大于同日期的空格格式行，
// 这些佣金会被永久卡在 pending_confirm，无法转为可提现。
func TestMarkPendingCommissionsAvailableHandlesMixedTimestampFormats(t *testing.T) {
	store, db := openTestStore(t)
	user := &userdomain.User{Email: "affiliate-tz@example.com", PasswordHash: "x", DisplayName: "tz", Status: constants.UserStatusActive}
	if err := db.Create(user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	profile := createTestProfile(t, store, user.ID, "AFFTZ")

	now := time.Now()
	due := now.Add(-time.Hour)            // 已到期
	notDue := now.Add(7 * 24 * time.Hour) // 未到期

	spaceFmt := due.Format("2006-01-02 15:04:05.999999999-07:00")
	isoFmt := due.Format("2006-01-02T15:04:05.999999999-07:00")

	cases := []struct {
		name       string
		confirmAt  string
		wantStatus string
	}{
		{"gorm-space-format-due", spaceFmt, constants.AffiliateCommissionStatusAvailable},
		{"iso-t-format-due", isoFmt, constants.AffiliateCommissionStatusAvailable},
		{"gorm-space-format-not-due", notDue.Format("2006-01-02 15:04:05.999999999-07:00"), constants.AffiliateCommissionStatusPendingConfirm},
		{"iso-t-format-not-due", notDue.Format("2006-01-02T15:04:05.999999999-07:00"), constants.AffiliateCommissionStatusPendingConfirm},
	}

	createdIDs := make([]uint, 0, len(cases))
	for i, tc := range cases {
		commission := &affiliatedomain.Commission{
			AffiliateProfileID: profile.ID,
			OrderID:            uint(900 + i),
			CommissionType:     constants.AffiliateCommissionTypeOrder,
			CommissionAmount:   money.FromDecimal(decimal.NewFromInt(5)),
			Status:             constants.AffiliateCommissionStatusPendingConfirm,
		}
		if err := store.CreateCommission(commission); err != nil {
			t.Fatalf("create commission %s: %v", tc.name, err)
		}
		// 直接写原始文本，绕开驱动写入以精确构造混存格式。
		if err := db.Model(&affiliatedomain.Commission{}).
			Where("id = ?", commission.ID).
			Update("confirm_at", tc.confirmAt).Error; err != nil {
			t.Fatalf("set confirm_at %s: %v", tc.name, err)
		}
		createdIDs = append(createdIDs, commission.ID)
	}

	affected, err := store.MarkPendingCommissionsAvailable(now, now)
	if err != nil {
		t.Fatalf("mark pending commissions available: %v", err)
	}
	if affected != 2 {
		t.Fatalf("expected 2 due commissions to become available, got %d", affected)
	}

	for i, tc := range cases {
		var status string
		if err := db.Raw("select status from affiliate_commissions where id = ?", createdIDs[i]).Scan(&status).Error; err != nil {
			t.Fatalf("read status %s: %v", tc.name, err)
		}
		if status != tc.wantStatus {
			t.Fatalf("case %s: expected status %q, got %q", tc.name, tc.wantStatus, status)
		}
	}
}
