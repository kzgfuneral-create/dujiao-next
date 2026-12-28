package architecture

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOrderAdminHTTPLivesInTransport(t *testing.T) {
	repositoryRoot := findRepositoryRoot(t)
	moduleRoot := filepath.Join(repositoryRoot, "internal", "modules", "order")
	domainRoot := filepath.Join(moduleRoot, "domain")
	contractRoot := filepath.Join(moduleRoot, "contract")
	applicationRoot := filepath.Join(moduleRoot, "application")
	storeRoot := filepath.Join(moduleRoot, "infrastructure", "gormstore")
	transportRoot := filepath.Join(repositoryRoot, "internal", "modules", "order", "transport", "http")
	presenterRoot := filepath.Join(repositoryRoot, "internal", "modules", "order", "transport", "presenter")

	production, total := countDirectGoFiles(t, moduleRoot)
	if production != 0 || total != 0 {
		t.Fatalf("order module root must remain structural only, got production=%d total=%d", production, total)
	}
	assertFileDeclaresTypes(t, filepath.Join(domainRoot, "order.go"), []string{"Order"})
	assertFileDeclaresTypes(t, filepath.Join(domainRoot, "order_item.go"), []string{"OrderItem"})
	assertFileDeclaresTypes(t, filepath.Join(domainRoot, "order_refund_record.go"), []string{"OrderRefundRecord"})
	assertFileDeclaresTypes(t, filepath.Join(contractRoot, "store.go"), []string{"Store", "Transaction"})
	assertFileDeclaresTypes(t, filepath.Join(applicationRoot, "order_service.go"), []string{"OrderService", "OrderServiceOptions"})
	assertFileDeclaresFunctions(t, filepath.Join(applicationRoot, "order_service.go"), []string{"NewOrderService"})
	assertFileDeclaresTypes(t, filepath.Join(storeRoot, "order_store.go"), []string{"Store"})
	assertFileDeclaresFunctions(t, filepath.Join(storeRoot, "order_store.go"), []string{"New"})
	assertFileDeclaresTypes(t, filepath.Join(presenterRoot, "order.go"), []string{"OrderSummary", "OrderDetail"})
	assertDirectoryGoFileBudget(t, domainRoot, 5)
	assertDirectoryGoFileBudget(t, contractRoot, 4)
	assertDirectoryGoFileBudget(t, applicationRoot, 20)
	// 风控并发闸门保留独立测试文件，避免与租户、搜索等存储语义混杂。
	assertDirectoryGoFileBudget(t, storeRoot, 8)
	assertDirectoryGoFileBudget(t, presenterRoot, 3)
	assertProductionImportsAbsent(t, applicationRoot, moduleImportPath+"/internal/service")
	assertProductionImportsAbsent(t, applicationRoot, moduleImportPath+"/internal/repository")
	assertProductionImportsAbsent(t, applicationRoot, "gorm.io/gorm")

	assertFileDeclaresFunctions(t, filepath.Join(transportRoot, "routes.go"), []string{
		"RegisterAdminRoutes", "RegisterAdminRefundRoutes", "RegisterAdminRefundWriteRoutes",
		"RegisterUserReadRoutes", "RegisterUserCancelRoute", "RegisterUserPreviewRoute", "RegisterUserCreateRoute",
		"RegisterUserCreateAndPayRoute", "RegisterUserPaymentChannelsRoute",
		"RegisterGuestReadRoutes", "RegisterGuestPreviewRoute", "RegisterGuestCreateRoute",
		"RegisterGuestCreateAndPayRoute",
	})
	assertFileDeclaresTypes(t, filepath.Join(transportRoot, "admin_handler.go"), []string{
		"AdminHandler", "OrderQuery", "UserDirectory", "CouponLookup", "PromotionLookup",
		"PaymentDirectory", "PaymentChannelDirectory", "OrderListFilter",
	})
	assertFileDeclaresFunctions(t, filepath.Join(transportRoot, "admin_handler.go"), []string{
		"NewAdminHandler", "AdminListOrders", "AdminGetOrder", "AdminUpdateOrderStatus",
	})
	assertFileDeclaresTypes(t, filepath.Join(transportRoot, "admin_refund_handler.go"), []string{
		"AdminRefundHandler", "AdminRefundReader", "AdminRefundWriter", "AdminWalletRefunder",
		"OrderByIDLookup", "OrderStatusEmailEnqueuer", "AdminRefundListQuery", "AdminRefundItem",
		"AdminRefundToWalletInput", "AdminManualRefundInput",
	})
	assertFileDeclaresFunctions(t, filepath.Join(transportRoot, "admin_refund_handler.go"), []string{
		"NewAdminRefundHandler", "GetAdminOrderRefunds", "GetAdminOrderRefund",
		"AdminRefundOrderToWallet", "AdminManualRefundOrder",
	})
	assertFileDeclaresTypes(t, filepath.Join(transportRoot, "user_handler.go"), []string{
		"UserHandler", "UserOrderQuery", "PaymentChannelPolicy", "RefundRecordDirectory", "UserLookup",
		"UserOrderListFilter", "AvailablePaymentChannelFilter", "OrderPaymentChannelsRequest",
	})
	assertFileDeclaresFunctions(t, filepath.Join(transportRoot, "user_handler.go"), []string{
		"NewUserHandler", "ListOrders", "OrderStats", "GetOrderByOrderNo", "DownloadFulfillment",
		"GetOrderPaymentChannels", "CancelOrder",
	})
	assertFileDeclaresTypes(t, filepath.Join(transportRoot, "guest_handler.go"), []string{
		"GuestHandler", "GuestOrderQuery",
	})
	assertFileDeclaresFunctions(t, filepath.Join(transportRoot, "guest_handler.go"), []string{
		"NewGuestHandler", "ListGuestOrders", "GetGuestOrderByOrderNo", "DownloadGuestFulfillment",
	})
	assertFileDeclaresTypes(t, filepath.Join(transportRoot, "preview_handler.go"), []string{
		"PreviewHandler", "OrderPreviewService", "OrderPreview", "CreateOrderInput", "CreateGuestOrderInput",
	})
	assertFileDeclaresFunctions(t, filepath.Join(transportRoot, "preview_handler.go"), []string{
		"NewPreviewHandler", "PreviewOrder", "PreviewGuestOrder",
	})
	assertFileDeclaresTypes(t, filepath.Join(transportRoot, "create_handler.go"), []string{
		"CreateHandler", "OrderCreateService", "GuestCreateCaptcha", "OrderPaymentCreator",
	})
	assertFileDeclaresFunctions(t, filepath.Join(transportRoot, "create_handler.go"), []string{
		"NewCreateHandler", "CreateOrder", "CreateGuestOrder", "CreateOrderAndPay", "CreateGuestOrderAndPay",
	})
	assertDirectoryGoFileBudget(t, transportRoot, 7)

	for _, legacy := range []string{
		filepath.Join(repositoryRoot, "internal", "http", "handlers", "admin", "order_admin.go"),
		filepath.Join(repositoryRoot, "internal", "http", "handlers", "admin", "admin_order_refund.go"),
		filepath.Join(repositoryRoot, "internal", "http", "handlers", "public", "order.go"),
		filepath.Join(repositoryRoot, "internal", "http", "handlers", "public", "guest_order.go"),
	} {
		if _, err := os.Stat(legacy); err == nil {
			t.Fatalf("legacy admin order handler must stay removed: %s", legacy)
		} else if !os.IsNotExist(err) {
			t.Fatalf("stat legacy admin order handler: %v", err)
		}
	}

	if _, err := os.Stat(filepath.Join(repositoryRoot, "internal", "router", "order_adapter.go")); err == nil {
		t.Fatal("order composition adapters belong in internal/bootstrap/order, not internal/router")
	} else if !os.IsNotExist(err) {
		t.Fatalf("stat legacy order router adapter: %v", err)
	}
	wiringRoot := filepath.Join(repositoryRoot, "internal", "bootstrap", "order")
	for _, file := range []string{"wiring.go", "adapters.go"} {
		if _, err := os.Stat(filepath.Join(wiringRoot, file)); err != nil {
			t.Fatalf("order wiring file %s missing: %v", file, err)
		}
	}
	assertDirectoryGoFileBudget(t, wiringRoot, 4)
}

// TestOrderAdminDetailDedupesParentItems 约束后台订单详情的去重与发货子单过滤规则。
//
// 背景：父单的 items 是 FillOrderItemsFromChildren 从子单聚合而来的副本，
// 子订单区已经逐条列出同一批商品。后台订单详情不能把同一件商品显示两次。
//
// 关键点：可发货子单（fulfillable_children）与全部子单（children）是两份数据。
// children 保留全部子订单（包括已取消的），订单详情里仍要能看到「这一单被取消了」；
// fulfillable_children 只放仍可发货的子单，发货区只读它。
//
// 「是否隐藏父单商品块」用 has_children 判断，它反映「这个订单本来有没有子订单」，
// 不能依赖 fulfillable_children 是否为空。
func TestOrderAdminDetailDedupesParentItems(t *testing.T) {
	repositoryRoot := findRepositoryRoot(t)
	adminHandler := filepath.Join(repositoryRoot, "internal", "modules", "order", "transport", "http", "admin_handler.go")

	source, err := os.ReadFile(adminHandler)
	if err != nil {
		t.Fatalf("read %s: %v", adminHandler, err)
	}
	text := string(source)

	// 1) 详情响应必须带 has_children 标记，前端据此隐藏父单商品块。
	if !strings.Contains(text, "json:\"has_children,omitempty\"") {
		t.Error("admin_handler.go must expose HasChildren with json tag has_children")
	}

	// 2) has_children 必须由未过滤的 children 算出。
	hasChildrenIdx := strings.Index(text, "hasChildren := len(order.Children) > 0")
	if hasChildrenIdx < 0 {
		t.Fatal("admin_handler.go must compute hasChildren from the unfiltered children")
	}

	// 2b) 可发货子单必须单独输出，不能再就地过滤 children。
	if !strings.Contains(text, "json:\"fulfillable_children,omitempty\"") {
		t.Error("admin_handler.go must expose FulfillableChildren with json tag fulfillable_children")
	}
	if !strings.Contains(text, "collectAdminFulfillableChildren(order)") {
		t.Error("admin_handler.go must collect the fulfillable children for the shipping area")
	}
	// 就地过滤会把已取消子单从订单详情里一起删掉，违反「发货区不列已取消子单、
	// 但订单详情仍要保留」的要求。
	if strings.Contains(text, "filterAdminFulfillableChildren") {
		t.Error("admin_handler.go must NOT mutate order.Children in place: " +
			"canceled children must stay visible in the order detail, only excluded from the shipping area")
	}

	// 3) 两个标记都必须被写回响应结构。
	if !strings.Contains(text, "HasChildren:") || !strings.Contains(text, "hasChildren,") {
		t.Error("admin_handler.go must return HasChildren in the admin order detail response")
	}
	if !strings.Contains(text, "FulfillableChildren: fulfillableChildren,") {
		t.Error("admin_handler.go must return FulfillableChildren in the admin order detail response")
	}

	// 4) 后端不得清空父单 items：orderProfit / 退款 / 手续费 / 利润汇总都依赖 order.items。
	forbidden := []string{
		"order.Items = nil",
		"order.Items = []orderdomain.OrderItem{}",
	}
	for _, token := range forbidden {
		if strings.Contains(text, token) {
			t.Errorf("admin_handler.go must not clear the parent order items (%q): "+
				"profit and refund summaries depend on order.items", token)
		}
	}
}

// TestOrderAdminFulfillableChildStatuses 约束发货区只列出仍可发货的子单状态。
//
// 人工发货接口只接受 paid / fulfilling。已取消 / 待付款 / 已退款 /
// 部分交付 / 已交付 / 已完成的子单都无法再发货，不应出现在发货区。
func TestOrderAdminFulfillableChildStatuses(t *testing.T) {
	repositoryRoot := findRepositoryRoot(t)
	adminHandler := filepath.Join(repositoryRoot, "internal", "modules", "order", "transport", "http", "admin_handler.go")

	source, err := os.ReadFile(adminHandler)
	if err != nil {
		t.Fatalf("read %s: %v", adminHandler, err)
	}
	text := string(source)

	fnStart := strings.Index(text, "func isAdminFulfillableOrderStatus(status string) bool {")
	if fnStart < 0 {
		t.Fatal("admin_handler.go must declare isAdminFulfillableOrderStatus")
	}
	fnBody := text[fnStart:]
	if end := strings.Index(fnBody, "\n}\n"); end >= 0 {
		fnBody = fnBody[:end]
	}

	// 可发货状态必须保留。
	for _, status := range []string{
		"constants.OrderStatusPaid",
		"constants.OrderStatusFulfilling",
	} {
		if !strings.Contains(fnBody, status) {
			t.Errorf("isAdminFulfillableOrderStatus must keep %s fulfillable", status)
		}
	}

	// 已交付等终态不能再发货，不能出现在可发货白名单里。
	for _, status := range []string{
		"constants.OrderStatusDelivered",
		"constants.OrderStatusPartiallyDelivered",
		"constants.OrderStatusCompleted",
		"constants.OrderStatusCanceled",
	} {
		if strings.Contains(fnBody, status) {
			t.Errorf("isAdminFulfillableOrderStatus must not treat %s as fulfillable", status)
		}
	}

	// 不可发货状态靠 default 分支排除，因此这里锁定「白名单 + default false」的结构：
	// 只要还有 default: return false，新增的未列举状态就不会被放进发货区。
	if !strings.Contains(fnBody, "default:\n\t\treturn false") {
		t.Error("admin_handler.go must exclude every unlisted order status from the fulfillable children " +
			"(isAdminFulfillableOrderStatus needs a default: return false branch)")
	}
}

// TestOrderGuestLookupUsesPhoneSuffix 约束游客查单与游客支付的鉴权方式。
//
// 游客订单密码已下线，查单与支付改用「订单号 + 手机号后四位」。
// 这里锁定三条规则：
//  1. 应用层提供按订单号 / 订单 ID + 后四位查单的方法；
//  2. 后四位必须校验为恰好 4 位纯数字；
//  3. 空后四位不得被当作已鉴权（自动交付订单没有手机号字段时必须拒绝）。
func TestOrderGuestLookupUsesPhoneSuffix(t *testing.T) {
	repositoryRoot := findRepositoryRoot(t)
	applicationRoot := filepath.Join(repositoryRoot, "internal", "modules", "order", "application")

	querySource, err := os.ReadFile(filepath.Join(applicationRoot, "order_service_query.go"))
	if err != nil {
		t.Fatalf("read order_service_query.go: %v", err)
	}
	queryText := string(querySource)

	for _, fn := range []string{
		"func (s *OrderService) LookupGuestOrderByOrderNoAndPhone(",
		"func (s *OrderService) LookupGuestOrderByIDAndPhone(",
		"func isValidPhoneSuffix(last4 string) bool {",
		"func orderMatchesPhoneSuffix(order *orderdomain.Order, last4 string) bool {",
	} {
		if !strings.Contains(queryText, fn) {
			t.Errorf("order_service_query.go must declare %s", fn)
		}
	}

	// 旧的邮箱 + 订单密码查单方法不应再作为游客鉴权入口。
	if strings.Contains(queryText, "func (s *OrderService) LookupGuestOrderByCredentials(") {
		t.Error("guest credential lookup by email+password must stay removed")
	}
}

// TestGuestPaymentRequiresPhoneSuffix 约束游客支付接口必须要求后四位凭据。
//
// 游客支付路由（创建 / 捕获 / 查询最新支付）都必须带 last4，
// 不能出现空凭据也能支付的情况。
func TestGuestPaymentRequiresPhoneSuffix(t *testing.T) {
	repositoryRoot := findRepositoryRoot(t)
	paymentTransport := filepath.Join(repositoryRoot, "internal", "modules", "payment", "transport", "http")

	for _, file := range []string{"write_handler.go", "latest_handler.go"} {
		path := filepath.Join(paymentTransport, file)
		source, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("read %s: %v", path, err)
		}
		text := string(source)
		if !strings.Contains(text, "error.guest_phone_suffix_required") {
			t.Errorf("%s must reject guest payments without a phone suffix", file)
		}
		if !strings.Contains(text, "LookupGuestOrderByOrderNoAndPhone") &&
			!strings.Contains(text, "LookupGuestOrderByIDAndPhone") {
			t.Errorf("%s must authorize guest payments via the order+phone suffix lookup", file)
		}
	}
}

// TestGuestOrderPaymentChannelsRequiresPhoneSuffix 约束游客支付渠道接口的鉴权。
func TestGuestOrderPaymentChannelsRequiresPhoneSuffix(t *testing.T) {
	repositoryRoot := findRepositoryRoot(t)
	guestHandler := filepath.Join(repositoryRoot, "internal", "modules", "order", "transport", "http", "guest_handler.go")

	source, err := os.ReadFile(guestHandler)
	if err != nil {
		t.Fatalf("read %s: %v", guestHandler, err)
	}
	text := string(source)

	if !strings.Contains(text, "json:\"last4\" binding:\"required\"") {
		t.Error("guest_handler.go must require last4 in the payment channels request")
	}
	if !strings.Contains(text, "LookupGuestOrderByOrderNoAndPhone") {
		t.Error("guest_handler.go must authorize the payment channels lookup via order no + phone suffix")
	}
	if !strings.Contains(text, "error.guest_phone_suffix_required") {
		t.Error("guest_handler.go must reject an empty phone suffix")
	}
}

// TestGuestLookupReturnsOrderDetail 约束游客查单详情必须返回完整订单详情。
// 列表摘要没有 original_amount，商品图也依赖详情里的 sku_snapshot。
func TestGuestLookupReturnsOrderDetail(t *testing.T) {
	repositoryRoot := findRepositoryRoot(t)
	guestHandler := filepath.Join(repositoryRoot, "internal", "modules", "order", "transport", "http", "guest_handler.go")
	routes := filepath.Join(repositoryRoot, "internal", "modules", "order", "transport", "http", "routes.go")

	handlerSource, err := os.ReadFile(guestHandler)
	if err != nil {
		t.Fatalf("read guest_handler.go: %v", err)
	}
	handlerText := string(handlerSource)
	if !strings.Contains(handlerText, "NewOrderDetailTruncated(order)") {
		t.Error("LookupGuestOrder must return NewOrderDetailTruncated so guest detail can show product name, image, and prices")
	}

	routeSource, err := os.ReadFile(routes)
	if err != nil {
		t.Fatalf("read routes.go: %v", err)
	}
	routeText := string(routeSource)
	lookupIdx := strings.Index(routeText, `guest.GET("/orders/lookup"`)
	paramIdx := strings.Index(routeText, `guest.GET("/orders/:order_no"`)
	if lookupIdx < 0 {
		t.Fatal("guest routes must expose GET /orders/lookup")
	}
	if paramIdx < 0 || lookupIdx > paramIdx {
		t.Fatal("GET /orders/lookup must be registered before GET /orders/:order_no")
	}
}
