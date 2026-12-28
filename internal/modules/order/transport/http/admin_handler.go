package orderhttp

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dujiao-next/internal/constants"

	paymentdomain "github.com/dujiao-next/internal/modules/payment/domain"

	orderdomain "github.com/dujiao-next/internal/modules/order/domain"

	coupondomain "github.com/dujiao-next/internal/modules/coupon/domain"

	promotiondomain "github.com/dujiao-next/internal/modules/promotion/domain"

	userdomain "github.com/dujiao-next/internal/modules/identity/user/domain"

	"github.com/dujiao-next/internal/platform/http/ginutil"
	"github.com/dujiao-next/internal/platform/http/response"

	"github.com/gin-gonic/gin"
)

var (
	ErrOrderNotFound         = errors.New("order not found")
	ErrOrderStatusInvalid    = errors.New("order status invalid")
	ErrGuestOrderNotFound    = errors.New("guest order not found")
	ErrOrderCancelNotAllowed = errors.New("order cancel not allowed")
)

// OrderListFilter 管理端订单列表过滤。
type OrderListFilter struct {
	Page           int
	PageSize       int
	UserID         uint
	UserKeyword    string
	Status         string
	OrderNo        string
	GuestEmail     string
	ProductKeyword string
	CreatedFrom    *time.Time
	CreatedTo      *time.Time
	SortBy         string
	SortOrder      string
}

// OrderQuery 管理端订单查询与状态更新端口。
type OrderQuery interface {
	ListOrdersForAdmin(filter OrderListFilter) ([]orderdomain.Order, int64, error)
	GetOrderForAdmin(orderID uint) (*orderdomain.Order, error)
	UpdateOrderStatus(orderID uint, status string) (*orderdomain.Order, error)
}

// UserDirectory 用户目录端口。
type UserDirectory interface {
	ListByIDs(ids []uint) ([]userdomain.User, error)
	GetByID(id uint) (*userdomain.User, error)
}

// CouponLookup 优惠券查询端口。
type CouponLookup interface {
	GetByID(id uint) (*coupondomain.Coupon, error)
}

// PromotionLookup 活动价查询端口。
type PromotionLookup interface {
	GetByID(id uint) (*promotiondomain.Promotion, error)
}

// PaymentDirectory 支付记录查询端口。
type PaymentDirectory interface {
	ListByOrderID(orderID uint) ([]paymentdomain.Payment, error)
}

// PaymentChannelDirectory 支付渠道查询端口。
type PaymentChannelDirectory interface {
	ListByIDs(ids []uint) ([]paymentdomain.PaymentChannel, error)
}

// AccountingPolicy 订单利润统计口径端口。
type AccountingPolicy interface {
	// RefundReversesCost 退款时是否按比例冲回成本，与仪表盘利润口径保持一致。
	RefundReversesCost() bool
}

// AdminHandler 处理后台订单 HTTP。
type AdminHandler struct {
	orders     OrderQuery
	users      UserDirectory
	coupons    CouponLookup
	promotions PromotionLookup
	payments   PaymentDirectory
	channels   PaymentChannelDirectory
	accounting AccountingPolicy
}

func NewAdminHandler(
	orders OrderQuery,
	users UserDirectory,
	coupons CouponLookup,
	promotions PromotionLookup,
	payments PaymentDirectory,
	channels PaymentChannelDirectory,
	accounting AccountingPolicy,
) *AdminHandler {
	if orders == nil || users == nil || coupons == nil || promotions == nil || payments == nil || channels == nil || accounting == nil {
		panic("order admin handler: required dependency is nil")
	}
	return &AdminHandler{
		orders:     orders,
		users:      users,
		coupons:    coupons,
		promotions: promotions,
		payments:   payments,
		channels:   channels,
		accounting: accounting,
	}
}

// AdminOrderListItem 管理端订单列表返回
type AdminOrderListItem struct {
	orderdomain.Order
	UserEmail       string `json:"user_email,omitempty"`
	UserDisplayName string `json:"user_display_name,omitempty"`
}

// AdminOrderPaymentItem 管理端订单详情中的支付项
type AdminOrderPaymentItem struct {
	paymentdomain.Payment
	ChannelName        string `json:"channel_name"`
	DisplayChannelType string `json:"display_channel_type,omitempty"`
}

// AdminOrderDetail 管理端订单详情返回
type AdminOrderDetail struct {
	orderdomain.Order
	UserEmail       string                  `json:"user_email,omitempty"`
	UserDisplayName string                  `json:"user_display_name,omitempty"`
	CouponCode      string                  `json:"coupon_code,omitempty"`
	PromotionName   string                  `json:"promotion_name,omitempty"`
	Payments        []AdminOrderPaymentItem `json:"payments,omitempty"`
	// HasChildren 表示该订单挂了子订单。父单的 items 是由子单聚合而来的副本，
	// 前端据此隐藏父单「订单明细」里的重复商品，只保留子订单区那一份。
	HasChildren bool `json:"has_children,omitempty"`
	// FulfillableChildren 是当前订单下仍可发货的子订单。
	// 发货区只读这个字段；Children 仍然保留全部子订单（包括已取消的），
	// 这样订单详情里还能看到「这一单被取消了」，只是它不出现在发货候选里。
	FulfillableChildren []orderdomain.Order `json:"fulfillable_children,omitempty"`
	// RefundReversesCost 为 true 时，订单详情利润在退款时按比例冲回成本。
	RefundReversesCost bool `json:"refund_reverses_cost"`
}

// AdminListOrders 管理端订单列表
func (h *AdminHandler) AdminListOrders(c *gin.Context) {
	page, pageSize := ginutil.ParsePagination(c)

	status := strings.TrimSpace(c.Query("status"))
	userIDRaw := c.Query("user_id")
	userKeyword := strings.TrimSpace(c.Query("user_keyword"))
	orderNo := strings.TrimSpace(c.Query("order_no"))
	if orderNo == "" {
		// 兼容旧查询参数 keyword。后台发货面板曾用它按订单号定位订单；
		// 这个参数以前被忽略，列表会退回最新订单，发货区就会显示别人的子单。
		orderNo = strings.TrimSpace(c.Query("keyword"))
	}
	guestEmail := strings.TrimSpace(c.Query("guest_email"))

	createdFrom, createdTo, err := ginutil.ParseQueryTimeRange(c, "created_from", "created_to")
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.bad_request", err)
		return
	}
	var userID uint
	userID, _ = ginutil.ParseQueryUint(userIDRaw, false)

	productKeyword := strings.TrimSpace(c.Query("product_keyword"))
	sortBy := strings.TrimSpace(c.Query("sort_by"))
	sortOrder := strings.TrimSpace(c.Query("sort_order"))

	orders, total, err := h.orders.ListOrdersForAdmin(OrderListFilter{
		Page:           page,
		PageSize:       pageSize,
		UserID:         userID,
		UserKeyword:    userKeyword,
		Status:         status,
		OrderNo:        orderNo,
		GuestEmail:     guestEmail,
		ProductKeyword: productKeyword,
		CreatedFrom:    createdFrom,
		CreatedTo:      createdTo,
		SortBy:         sortBy,
		SortOrder:      sortOrder,
	})
	if err != nil {
		ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		return
	}

	pagination := response.BuildPagination(page, pageSize, total)
	userMap := map[uint]userdomain.User{}
	userIDs := make([]uint, 0, len(orders))
	seen := map[uint]struct{}{}
	for _, order := range orders {
		if order.UserID == 0 {
			continue
		}
		if _, ok := seen[order.UserID]; ok {
			continue
		}
		seen[order.UserID] = struct{}{}
		userIDs = append(userIDs, order.UserID)
	}
	if len(userIDs) > 0 {
		users, err := h.users.ListByIDs(userIDs)
		if err != nil {
			ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
			return
		}
		for _, user := range users {
			userMap[user.ID] = user
		}
	}

	items := make([]AdminOrderListItem, 0, len(orders))
	for _, order := range orders {
		var email, displayName string
		if user, ok := userMap[order.UserID]; ok {
			email = user.Email
			displayName = user.DisplayName
		}
		items = append(items, AdminOrderListItem{
			Order:           order,
			UserEmail:       email,
			UserDisplayName: displayName,
		})
	}

	response.SuccessWithPage(c, items, pagination)
}

// collectAdminFulfillableChildren 返回当前订单下仍可发货的子订单。
//
// 后端 withChildren 预加载子订单时只过滤软删除，不过滤状态，已取消的子单
// （例如 DJ20261225122910760805-01）会被原样返回。发货接口本身会拒绝已取消
// 订单，所以发货区只能列出仍可发货的子单。
//
// 关键：这个函数**不修改** order.Children。已取消的子单必须仍然留在订单详情里
// （客服要能看到「这一单被取消了」），只是不能出现在发货候选里。
// 因此可发货子单单独放在 FulfillableChildren 字段里，前端发货区只读它。
func collectAdminFulfillableChildren(order *orderdomain.Order) []orderdomain.Order {
	if order == nil || len(order.Children) == 0 {
		return nil
	}
	kept := make([]orderdomain.Order, 0, len(order.Children))
	for _, child := range order.Children {
		if isAdminFulfillableOrderStatus(child.Status) {
			kept = append(kept, child)
		}
	}
	if len(kept) == 0 {
		return nil
	}
	return kept
}

// isAdminFulfillableOrderStatus 判断子订单状态是否仍允许发货。
// 人工发货接口只接受 paid / fulfilling；已交付、部分交付、已取消的子单都不能再发货。
func isAdminFulfillableOrderStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case constants.OrderStatusPaid, constants.OrderStatusFulfilling:
		return true
	default:
		return false
	}
}

// AdminGetOrder 管理端订单详情
func (h *AdminHandler) AdminGetOrder(c *gin.Context) {
	orderID, err := ginutil.ParseParamUint(c, "id")
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.order_item_invalid", nil)
		return
	}

	order, err := h.orders.GetOrderForAdmin(orderID)
	if err != nil {
		switch {
		case errors.Is(err, ErrOrderNotFound):
			ginutil.RespondError(c, response.CodeNotFound, "error.order_not_found", nil)
		default:
			ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		}
		return
	}
	var email, displayName string
	if order.UserID != 0 {
		user, err := h.users.GetByID(order.UserID)
		if err != nil {
			ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
			return
		}
		if user != nil {
			email = user.Email
			displayName = user.DisplayName
		}
	}

	var couponCode string
	if order.CouponID != nil && *order.CouponID > 0 {
		coupon, err := h.coupons.GetByID(*order.CouponID)
		if err != nil {
			ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
			return
		}
		if coupon != nil {
			couponCode = coupon.Code
		}
	}

	var promotionName string
	if order.PromotionID != nil && *order.PromotionID > 0 {
		promotion, err := h.promotions.GetByID(*order.PromotionID)
		if err != nil {
			ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
			return
		}
		if promotion != nil {
			promotionName = promotion.Name
		}
	}

	promotionNameMap := make(map[uint]string)
	for i := range order.Items {
		item := order.Items[i]
		if item.PromotionID == nil || *item.PromotionID == 0 {
			continue
		}
		promotionID := *item.PromotionID
		if _, ok := promotionNameMap[promotionID]; ok {
			continue
		}
		promotion, err := h.promotions.GetByID(promotionID)
		if err != nil {
			ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
			return
		}
		if promotion != nil {
			promotionNameMap[promotionID] = promotion.Name
		} else {
			promotionNameMap[promotionID] = ""
		}
	}
	for i := range order.Children {
		for _, item := range order.Children[i].Items {
			if item.PromotionID == nil || *item.PromotionID == 0 {
				continue
			}
			promotionID := *item.PromotionID
			if _, ok := promotionNameMap[promotionID]; ok {
				continue
			}
			promotion, err := h.promotions.GetByID(promotionID)
			if err != nil {
				ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
				return
			}
			if promotion != nil {
				promotionNameMap[promotionID] = promotion.Name
			} else {
				promotionNameMap[promotionID] = ""
			}
		}
	}
	for i := range order.Items {
		item := &order.Items[i]
		if item.PromotionID == nil || *item.PromotionID == 0 {
			continue
		}
		item.PromotionName = promotionNameMap[*item.PromotionID]
	}
	for i := range order.Children {
		for j := range order.Children[i].Items {
			item := &order.Children[i].Items[j]
			if item.PromotionID == nil || *item.PromotionID == 0 {
				continue
			}
			item.PromotionName = promotionNameMap[*item.PromotionID]
		}
	}

	payments, err := h.payments.ListByOrderID(order.ID)
	if err != nil {
		ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		return
	}
	channelNameMap, err := h.resolvePaymentChannelNames(payments)
	if err != nil {
		ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		return
	}
	paymentItems := make([]AdminOrderPaymentItem, 0, len(payments))
	for _, payment := range payments {
		payment.PayerIPCheck = paymentdomain.ExtractPayerIPCheck(payment.ProviderPayload)
		paymentItems = append(paymentItems, AdminOrderPaymentItem{
			Payment:            payment,
			ChannelName:        channelNameMap[payment.ChannelID],
			DisplayChannelType: paymentDisplayChannelType(payment),
		})
	}

	order.TruncateFulfillmentPayload()
	// 记录该订单是否挂了子订单：父单的 items 是由子单聚合而来的副本，
	// 子订单区已经逐条列出商品，父单「订单明细」不应再重复渲染同一批商品。
	// 这个标记必须独立于发货子单过滤结果，否则「子单全部不可发货」时
	// children 被过滤成空，前端又会显示出重复商品。
	hasChildren := len(order.Children) > 0
	fulfillableChildren := collectAdminFulfillableChildren(order)
	response.Success(c, AdminOrderDetail{
		Order:               *order,
		UserEmail:           email,
		UserDisplayName:     displayName,
		CouponCode:          couponCode,
		PromotionName:       promotionName,
		Payments:            paymentItems,
		HasChildren:         hasChildren,
		FulfillableChildren: fulfillableChildren,

		RefundReversesCost: h.accounting.RefundReversesCost(),
	})
}

func (h *AdminHandler) resolvePaymentChannelNames(payments []paymentdomain.Payment) (map[uint]string, error) {
	channelIDs := make([]uint, 0, len(payments))
	seen := make(map[uint]struct{})
	for _, payment := range payments {
		if payment.ChannelID == 0 {
			continue
		}
		if _, ok := seen[payment.ChannelID]; ok {
			continue
		}
		seen[payment.ChannelID] = struct{}{}
		channelIDs = append(channelIDs, payment.ChannelID)
	}
	result := make(map[uint]string)
	if len(channelIDs) == 0 {
		return result, nil
	}
	channels, err := h.channels.ListByIDs(channelIDs)
	if err != nil {
		return nil, err
	}
	for _, channel := range channels {
		result[channel.ID] = channel.Name
	}
	return result, nil
}

func paymentDisplayChannelType(payment paymentdomain.Payment) string {
	if displayChannelType := strings.TrimSpace(payment.DisplayChannelType); displayChannelType != "" {
		return displayChannelType
	}
	value, ok := payment.ProviderPayload["display_channel_type"]
	if !ok || value == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(value))
}

// AdminUpdateOrderStatusRequest 管理端更新订单状态请求
type AdminUpdateOrderStatusRequest struct {
	Status string `json:"status" binding:"required"`
}

// AdminUpdateOrderStatus 管理端更新订单状态
func (h *AdminHandler) AdminUpdateOrderStatus(c *gin.Context) {
	orderID, err := ginutil.ParseParamUint(c, "id")
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.order_item_invalid", nil)
		return
	}

	var req AdminUpdateOrderStatusRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		ginutil.RespondBindError(c, err)
		return
	}

	order, err := h.orders.UpdateOrderStatus(orderID, req.Status)
	if err != nil {
		switch {
		case errors.Is(err, ErrOrderNotFound):
			ginutil.RespondError(c, response.CodeNotFound, "error.order_not_found", nil)
		case errors.Is(err, ErrOrderStatusInvalid):
			ginutil.RespondError(c, response.CodeBadRequest, "error.order_status_invalid", nil)
		default:
			ginutil.RespondError(c, response.CodeInternal, "error.order_update_failed", err)
		}
		return
	}

	response.Success(c, order)
}
