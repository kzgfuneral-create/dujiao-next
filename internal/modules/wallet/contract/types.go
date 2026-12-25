package contract

import (
	"time"

	"github.com/dujiao-next/internal/shared/money"
)

type AccountListFilter struct {
	Page     int
	PageSize int
	UserID   uint
}

type TransactionListFilter struct {
	Page        int
	PageSize    int
	UserID      uint
	OrderID     uint
	Type        string
	Direction   string
	CreatedFrom *time.Time
	CreatedTo   *time.Time
}

type RechargeListFilter struct {
	Page         int
	PageSize     int
	RechargeNo   string
	UserID       uint
	UserKeyword  string
	PaymentID    uint
	ChannelID    uint
	ProviderType string
	ChannelType  string
	Status       string
	CreatedFrom  *time.Time
	CreatedTo    *time.Time
	PaidFrom     *time.Time
	PaidTo       *time.Time
}

type RechargeInput struct {
	UserID   uint
	Amount   money.Amount
	Currency string
	Remark   string
}

type AdjustBalanceInput struct {
	UserID          uint
	OperatorAdminID uint
	Delta           money.Amount
	Currency        string
	Remark          string
}

type CreditInput struct {
	UserID    uint
	Amount    money.Amount
	Currency  string
	Type      string
	Reference string
	Remark    string
	OrderID   *uint
}

type OrderBalanceInput struct {
	OrderID          uint
	UserID           uint
	TotalAmount      money.Amount
	WalletPaidAmount money.Amount
	Currency         string
	UseBalance       bool
	// RequireFullAmount 表示本次支付必须由余额全额覆盖，不存在在线渠道兜底。
	// 此时余额不足以覆盖订单总额会直接返回 ErrInsufficientBalance，
	// 而不是少扣一部分、把缺口留给不存在的在线渠道。
	// 允许「余额部分抵扣 + 差额在线支付」的场景必须保持 false。
	RequireFullAmount bool
}

type OrderReleaseInput struct {
	OrderID          uint
	UserID           uint
	WalletPaidAmount money.Amount
	TotalAmount      money.Amount
	Currency         string
	TransactionType  string
	Remark           string
}

type RechargeRefundFeeSnapshot struct {
	PaymentAmount money.Amount
	PaymentFee    money.Amount
}

type RechargeRefundInput struct {
	FeeSnapshot        RechargeRefundFeeSnapshot
	PaymentFeeRefunded bool
	RechargeID         uint
	AdminID            uint
	Amount             money.Amount
	Remark             string
	RequestID          string
}
