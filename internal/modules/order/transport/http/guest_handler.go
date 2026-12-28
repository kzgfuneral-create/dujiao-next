package orderhttp

import (
	"errors"
	"strings"

	"github.com/shopspring/decimal"

	orderdomain "github.com/dujiao-next/internal/modules/order/domain"

	"github.com/dujiao-next/internal/constants"
	orderpresenter "github.com/dujiao-next/internal/modules/order/transport/presenter"
	reseller "github.com/dujiao-next/internal/modules/reseller/contract"
	"github.com/dujiao-next/internal/platform/http/ginutil"
	"github.com/dujiao-next/internal/platform/http/response"
	"github.com/dujiao-next/internal/shared/money"

	"github.com/gin-gonic/gin"
)

// GuestOrderQuery 游客订单只读端口。
type GuestOrderQuery interface {
	ListOrdersByGuestForTenant(tenant reseller.TenantContext, email, password string, page, pageSize int) ([]orderdomain.Order, int64, error)
	GetOrderByGuestOrderNoForTenant(tenant reseller.TenantContext, orderNo, email, password string) (*orderdomain.Order, error)
	GetAnyOrderByGuestOrderNoForTenant(tenant reseller.TenantContext, orderNo, email, password string) (*orderdomain.Order, error)
	// LookupGuestOrderByOrderNoAndPhone 按「订单号 + 手机号后四位」查询游客订单。
	LookupGuestOrderByOrderNoAndPhone(tenant reseller.TenantContext, orderNo, last4 string) (*orderdomain.Order, error)
	// LookupGuestOrderByIDAndPhone 按「订单 ID + 手机号后四位」查询游客订单。
	LookupGuestOrderByIDAndPhone(tenant reseller.TenantContext, orderID uint, last4 string) (*orderdomain.Order, error)
}

// GuestHandler 处理前台游客订单只读 HTTP。
type GuestHandler struct {
	orders   GuestOrderQuery
	payments PaymentChannelPolicy
	refunds  RefundRecordDirectory
}

func NewGuestHandler(orders GuestOrderQuery, payments PaymentChannelPolicy, refunds RefundRecordDirectory) *GuestHandler {
	if orders == nil {
		panic("order guest handler: orders is nil")
	}
	return &GuestHandler{orders: orders, payments: payments, refunds: refunds}
}

// LookupGuestOrder 按「订单号 + 手机号后四位」查询游客订单。
//
// 查单不再要求下单邮箱与订单密码：手机号后四位在订单项的人工交付表单里校验。
// 订单号或手机号后四位不匹配时统一返回 404，避免暴露订单是否存在。
func (h *GuestHandler) LookupGuestOrder(c *gin.Context) {
	orderNo := strings.TrimSpace(c.Query("order_no"))
	last4 := strings.TrimSpace(c.Query("last4"))
	if orderNo == "" || last4 == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.order_item_invalid", nil)
		return
	}
	order, err := h.orders.LookupGuestOrderByOrderNoAndPhone(tenantFromRequest(c), orderNo, last4)
	if err != nil {
		if errors.Is(err, ErrGuestOrderNotFound) {
			ginutil.RespondError(c, response.CodeNotFound, "error.guest_order_not_found", nil)
			return
		}
		ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		return
	}
	if order == nil {
		ginutil.RespondError(c, response.CodeNotFound, "error.guest_order_not_found", nil)
		return
	}
	// 游客订单详情页需要商品名、规格图、单价和原始金额，列表摘要不够。
	// 校验方式仍是「订单号 + 手机号后四位」，这里只把已通过校验的订单按详情返回。
	orderDetail := orderpresenter.NewOrderDetailTruncated(order)
	enrichOrderWithAllowedChannels(h.payments, order, &orderDetail)
	enrichOrderWithRefundRecords(h.refunds, order, &orderDetail)
	response.Success(c, orderDetail)
}

// ListGuestOrders 获取游客订单列表
func (h *GuestHandler) ListGuestOrders(c *gin.Context) {
	email, password, ok := ginutil.GetGuestCredentials(c)
	orderNo := strings.TrimSpace(c.Query("order_no"))
	if !ok || email == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.guest_email_required", nil)
		return
	}
	if password == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.guest_password_required", nil)
		return
	}

	if orderNo != "" {
		order, err := h.orders.GetOrderByGuestOrderNoForTenant(tenantFromRequest(c), orderNo, email, password)
		if err != nil {
			if errors.Is(err, ErrGuestOrderNotFound) {
				pagination := response.Pagination{
					Page:      1,
					PageSize:  1,
					Total:     0,
					TotalPage: 1,
				}
				response.SuccessWithPage(c, []orderdomain.Order{}, pagination)
				return
			}
			ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
			return
		}
		pagination := response.Pagination{
			Page:      1,
			PageSize:  1,
			Total:     1,
			TotalPage: 1,
		}
		response.SuccessWithPage(c, orderpresenter.NewOrderSummaryList([]orderdomain.Order{*order}), pagination)
		return
	}

	page, pageSize := ginutil.ParsePagination(c)

	orders, total, err := h.orders.ListOrdersByGuestForTenant(tenantFromRequest(c), email, password, page, pageSize)
	if err != nil {
		ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		return
	}
	pagination := response.BuildPagination(page, pageSize, total)
	response.SuccessWithPage(c, orderpresenter.NewOrderSummaryList(orders), pagination)
}

// GetGuestOrderByOrderNo 按订单号获取游客订单详情
func (h *GuestHandler) GetGuestOrderByOrderNo(c *gin.Context) {
	email, password, ok := ginutil.GetGuestCredentials(c)
	if !ok || email == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.guest_email_required", nil)
		return
	}
	if password == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.guest_password_required", nil)
		return
	}
	orderNo := strings.TrimSpace(c.Param("order_no"))
	if orderNo == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.order_item_invalid", nil)
		return
	}
	order, err := h.orders.GetOrderByGuestOrderNoForTenant(tenantFromRequest(c), orderNo, email, password)
	if err != nil {
		if errors.Is(err, ErrGuestOrderNotFound) {
			ginutil.RespondError(c, response.CodeNotFound, "error.guest_order_not_found", nil)
			return
		}
		ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		return
	}
	orderDetail := orderpresenter.NewOrderDetailTruncated(order)
	enrichOrderWithAllowedChannels(h.payments, order, &orderDetail)
	enrichOrderWithRefundRecords(h.refunds, order, &orderDetail)
	response.Success(c, orderDetail)
}

// DownloadGuestFulfillment 下载订单交付内容（游客）
// 支持父订单或子订单的 order_no
func (h *GuestHandler) DownloadGuestFulfillment(c *gin.Context) {
	email, password, ok := ginutil.GetGuestCredentials(c)
	if !ok || email == "" || password == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.guest_email_required", nil)
		return
	}
	orderNo := strings.TrimSpace(c.Param("order_no"))
	if orderNo == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.order_item_invalid", nil)
		return
	}
	order, err := h.orders.GetAnyOrderByGuestOrderNoForTenant(tenantFromRequest(c), orderNo, email, password)
	if err != nil {
		if errors.Is(err, ErrGuestOrderNotFound) {
			ginutil.RespondError(c, response.CodeNotFound, "error.guest_order_not_found", nil)
			return
		}
		ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		return
	}
	if order == nil {
		ginutil.RespondError(c, response.CodeNotFound, "error.guest_order_not_found", nil)
		return
	}
	respondFulfillmentDownload(c, order)
}

// GuestPaymentChannelsRequest 游客查询订单可用支付渠道请求。
type GuestPaymentChannelsRequest struct {
	OrderNo string `json:"order_no" binding:"required"`
	// Last4 订单项人工交付表单里的手机号后四位，作为鉴权凭据。
	Last4 string `json:"last4" binding:"required"`
}

// GetGuestPaymentChannels 查询游客订单可用支付渠道。
//
// 游客订单密码已下线，这里改用「订单号 + 手机号后四位」鉴权：
// 校验通过后返回该订单商品允许的支付渠道，前台据此展示收款信息。
func (h *GuestHandler) GetGuestPaymentChannels(c *gin.Context) {
	var req GuestPaymentChannelsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		ginutil.RespondBindError(c, err)
		return
	}

	last4 := strings.TrimSpace(req.Last4)
	if last4 == "" {
		ginutil.RespondError(c, response.CodeBadRequest, "error.guest_phone_suffix_required", nil)
		return
	}

	order, err := h.orders.LookupGuestOrderByOrderNoAndPhone(tenantFromRequest(c), strings.TrimSpace(req.OrderNo), last4)
	if err != nil {
		if errors.Is(err, ErrGuestOrderNotFound) {
			ginutil.RespondError(c, response.CodeNotFound, "error.guest_order_not_found", nil)
			return
		}
		ginutil.RespondError(c, response.CodeInternal, "error.order_fetch_failed", err)
		return
	}

	amount, err := h.guestPayableAmount(order)
	if err != nil {
		ginutil.RespondError(c, response.CodeBadRequest, "error.bad_request", err)
		return
	}

	channels, err := h.payments.GetAvailableChannels(AvailablePaymentChannelFilter{
		TargetAmount: amount,
		User:         nil,
		PaymentType:  constants.PaymentTypeOrder,
	})
	if err != nil {
		ginutil.RespondError(c, response.CodeInternal, "error.payment_fetch_failed", err)
		return
	}

	allItems := append([]orderdomain.OrderItem{}, order.Items...)
	for _, child := range order.Children {
		allItems = append(allItems, child.Items...)
	}
	allowedIDs := h.payments.GetAllowedChannelIDsForOrder(allItems)
	if allowedIDs != nil {
		allowedSet := make(map[uint]struct{}, len(allowedIDs))
		for _, id := range allowedIDs {
			allowedSet[id] = struct{}{}
		}
		filtered := make([]map[string]interface{}, 0, len(channels))
		for _, channel := range channels {
			channelID, ok := channel["id"].(uint)
			if !ok {
				continue
			}
			if _, matched := allowedSet[channelID]; matched {
				filtered = append(filtered, channel)
			}
		}
		channels = filtered
	}

	response.Success(c, channels)
}

// guestPayableAmount 计算游客订单待支付金额。
func (h *GuestHandler) guestPayableAmount(order *orderdomain.Order) (*money.Amount, error) {
	total := decimal.Zero
	if order != nil {
		total = order.TotalAmount.Decimal
	}
	if total.LessThanOrEqual(decimal.Zero) {
		return nil, errors.New("order amount is not positive")
	}
	return &money.Amount{Decimal: total}, nil
}
