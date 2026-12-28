package integrationtest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/dujiao-next/internal/constants"
	productdomain "github.com/dujiao-next/internal/modules/catalog/product/domain"
	producthttp "github.com/dujiao-next/internal/modules/catalog/product/transport/http"
	productpresenter "github.com/dujiao-next/internal/modules/catalog/product/transport/presenter"
	"github.com/dujiao-next/internal/shared/money"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// TestPublicProductPurchaseLimitUsesRealStockRegardlessOfDisplayMode 验证：
// purchase_limit 必须反映真实可售库存，且不受库存展示模式（status/range/hidden）掩码影响。
//
// 背景：展示模式下 manual_stock_total 会被掩码成 1，前端据此无法钳制数量，
// 导致可提交远超真实库存的数量。purchase_limit 是独立字段，必须给出真实值。
func TestPublicProductPurchaseLimitUsesRealStockRegardlessOfDisplayMode(t *testing.T) {
	gin.SetMode(gin.TestMode)
	dsn := fmt.Sprintf("file:catalog_public_purchase_limit_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	if err := db.AutoMigrate(); err != nil {
		t.Fatalf("auto migrate failed: %v", err)
	}

	tests := []struct {
		name          string
		displayMode   string
		manualStock   int
		wantLimit     int
		wantDisplayed int
	}{
		{name: "status mode keeps real limit of one", displayMode: constants.ProductStockDisplayStatus, manualStock: 1, wantLimit: 1, wantDisplayed: 1},
		{name: "range mode keeps real limit", displayMode: constants.ProductStockDisplayRange, manualStock: 7, wantLimit: 7, wantDisplayed: 1},
		{name: "hidden mode keeps real limit", displayMode: constants.ProductStockDisplayHidden, manualStock: 3, wantLimit: 3, wantDisplayed: 1},
		{name: "exact mode reports real limit", displayMode: constants.ProductStockDisplayExact, manualStock: 5, wantLimit: 5, wantDisplayed: 5},
		{name: "unlimited keeps unlimited semantics", displayMode: constants.ProductStockDisplayStatus, manualStock: constants.ManualStockUnlimited, wantLimit: constants.ManualStockUnlimited, wantDisplayed: constants.ManualStockUnlimited},
		{name: "sold out reports zero limit", displayMode: constants.ProductStockDisplayStatus, manualStock: 0, wantLimit: 0, wantDisplayed: 0},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			queries := staticPublicProductQueries{product: productdomain.Product{
				ID:               1,
				Slug:             "purchase-limit",
				FulfillmentType:  constants.FulfillmentTypeManual,
				StockDisplayMode: test.displayMode,
				PriceAmount:      money.FromDecimal(decimal.RequireFromString("10.00")),
				SKUs: []productdomain.ProductSKU{
					{
						ID:               11,
						SKUCode:          "LIMIT-1",
						IsActive:         true,
						PriceAmount:      money.FromDecimal(decimal.RequireFromString("10.00")),
						ManualStockTotal: test.manualStock,
					},
				},
			}}
			handler := producthttp.NewPublicHandler(queries, nil, nil, nil, nil, nil, emptyRelatedPostReader{})

			router := gin.New()
			producthttp.RegisterPublicRoutes(router, handler)
			request := httptest.NewRequest(http.MethodGet, "/products/purchase-limit", nil)
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, request)
			if recorder.Code != http.StatusOK {
				t.Fatalf("expected status 200, got %d body=%s", recorder.Code, recorder.Body.String())
			}

			var envelope struct {
				Data productpresenter.Product `json:"data"`
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
				t.Fatalf("decode product response: %v", err)
			}
			if len(envelope.Data.SKUs) != 1 {
				t.Fatalf("expected 1 sku, got %d", len(envelope.Data.SKUs))
			}
			sku := envelope.Data.SKUs[0]
			if sku.PurchaseLimit != test.wantLimit {
				t.Fatalf("expected purchase_limit %d, got %d", test.wantLimit, sku.PurchaseLimit)
			}
			if sku.ManualStockTotal != test.wantDisplayed {
				t.Fatalf("expected masked manual_stock_total %d, got %d", test.wantDisplayed, sku.ManualStockTotal)
			}
			// 精确库存字段不得在非 exact 模式下泄露。
			if test.displayMode != constants.ProductStockDisplayExact && sku.ManualStockAvailableExact != nil {
				t.Fatalf("manual_stock_available_exact must stay hidden in %s mode, got %v", test.displayMode, *sku.ManualStockAvailableExact)
			}
		})
	}
}
