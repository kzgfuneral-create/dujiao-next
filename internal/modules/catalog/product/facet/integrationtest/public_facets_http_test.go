package integrationtest

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	categorydomain "github.com/dujiao-next/internal/modules/catalog/category/domain"
	productapplication "github.com/dujiao-next/internal/modules/catalog/product/application"
	productdomain "github.com/dujiao-next/internal/modules/catalog/product/domain"
	facetapp "github.com/dujiao-next/internal/modules/catalog/product/facet/application"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	facetgormstore "github.com/dujiao-next/internal/modules/catalog/product/facet/store/gormstore"
	productgormstore "github.com/dujiao-next/internal/modules/catalog/product/store/gormstore"
	producthttp "github.com/dujiao-next/internal/modules/catalog/product/transport/http"
	productpresenter "github.com/dujiao-next/internal/modules/catalog/product/transport/presenter"
	contentcontract "github.com/dujiao-next/internal/modules/content/contract"
	reseller "github.com/dujiao-next/internal/modules/reseller/contract"
	"github.com/dujiao-next/internal/shared/jsonmap"
	"github.com/dujiao-next/internal/shared/money"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// publicFacetProductQueries 是公开商品接口的最小实现，直接走真实的商品 Store。
type publicFacetProductQueries struct {
	read *productapplication.Service
}

func (q publicFacetProductQueries) ListPublicForTenant(_ reseller.TenantContext, categoryID, search string, page, pageSize int) ([]productdomain.Product, int64, error) {
	return q.read.ListPublicWithFacets(categoryID, search, "", page, pageSize)
}

func (q publicFacetProductQueries) ListPublicForTenantWithFacets(_ reseller.TenantContext, categoryID, search, facetsQuery string, page, pageSize int) ([]productdomain.Product, int64, error) {
	return q.read.ListPublicWithFacets(categoryID, search, facetsQuery, page, pageSize)
}

func (q publicFacetProductQueries) GetPublicBySlugForTenant(_ reseller.TenantContext, slug string) (*productdomain.Product, error) {
	return q.read.GetPublicBySlug(slug)
}

func (publicFacetProductQueries) ApplyAutoStockCounts([]productdomain.Product) error { return nil }

func (publicFacetProductQueries) ResolveCategoryPath(uint) ([]productapplication.CategoryPathItem, error) {
	return nil, nil
}

func (publicFacetProductQueries) ListFacetValueIDs(uint) ([]uint, error) {
	return nil, nil
}

// TestPublicProductsEndpointHonoursFacetsQueryParam 校验公开商品列表的 facets 端到端生效。
func TestPublicProductsEndpointHonoursFacetsQueryParam(t *testing.T) {
	gin.SetMode(gin.TestMode)

	dsn := fmt.Sprintf("file:public_facets_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	if err := db.AutoMigrate(
		&categorydomain.Category{},
		&productdomain.Product{},
		&productdomain.ProductSKU{},
		&facetdomain.Facet{},
		&facetdomain.FacetValue{},
		&facetdomain.ProductFacetValue{},
	); err != nil {
		t.Fatalf("auto migrate failed: %v", err)
	}

	facetStore := facetgormstore.New(db)
	facetService := facetapp.NewService(facetStore, facetStore)
	productRepo := productgormstore.NewProductStore(db)
	readService := productapplication.NewService(productapplication.Options{
		Products:    productRepo,
		Facets:      facetService,
		FacetValues: facetService,
	})

	facet, err := facetService.CreateFacet(facetapp.FacetInput{
		Slug:     "type",
		NameJSON: map[string]interface{}{"zh-CN": "类型"},
	})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	roaming, err := facetService.CreateFacetValue(facetapp.FacetValueInput{
		FacetID:  facet.ID,
		Slug:     "roaming",
		NameJSON: map[string]interface{}{"zh-CN": "漫游上网"},
	})
	if err != nil {
		t.Fatalf("create value: %v", err)
	}

	category := categorydomain.Category{Slug: "public-facet-cat", NameJSON: jsonmap.JSON{"zh-CN": "分类"}, IsActive: true}
	if err := db.Create(&category).Error; err != nil {
		t.Fatalf("create category failed: %v", err)
	}
	createProduct := func(slug string) uint {
		product := productdomain.Product{
			CategoryID:      category.ID,
			Slug:            slug,
			TitleJSON:       jsonmap.JSON{"zh-CN": slug},
			PriceAmount:     money.FromDecimal(decimal.NewFromInt(10)),
			FulfillmentType: "manual",
			IsActive:        true,
		}
		if err := db.Create(&product).Error; err != nil {
			t.Fatalf("create product %s failed: %v", slug, err)
		}
		return product.ID
	}
	attachedID := createProduct("public-facet-attached")
	createProduct("public-facet-plain")
	if err := facetService.ReplaceProductValues(attachedID, []uint{roaming.ID}); err != nil {
		t.Fatalf("attach value: %v", err)
	}

	router := gin.New()
	producthttp.RegisterPublicRoutes(router, producthttp.NewPublicHandler(
		publicFacetProductQueries{read: readService},
		nil, nil, nil, nil, nil, emptyRelatedPosts{},
	))

	// 不传 facets：两个商品都返回。
	recorder := requestPublicProducts(t, router, "/products")
	if got := publicProductSlugs(t, recorder); len(got) != 2 {
		t.Fatalf("expected 2 products without facets, got %#v", got)
	}

	// 传 facets：只返回挂了该取值的商品。
	recorder = requestPublicProducts(t, router, "/products?facets=type:roaming")
	if got := publicProductSlugs(t, recorder); len(got) != 1 || got[0] != "public-facet-attached" {
		t.Fatalf("expected only the attached product, got %#v", got)
	}

	// 非法 facets 被忽略：结果与不传一致。
	for _, raw := range []string{"", "broken", "type:", ":roaming"} {
		recorder = requestPublicProducts(t, router, "/products?facets="+raw)
		if got := publicProductSlugs(t, recorder); len(got) != 2 {
			t.Fatalf("facets=%q should be ignored, got %#v", raw, got)
		}
	}
}

func requestPublicProducts(t *testing.T, router *gin.Engine, path string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, path, nil)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status 200 for %s, got %d body=%s", path, recorder.Code, recorder.Body.String())
	}
	return recorder
}

func publicProductSlugs(t *testing.T, recorder *httptest.ResponseRecorder) []string {
	t.Helper()
	var envelope struct {
		StatusCode int `json:"status_code"`
		Data       []struct {
			Slug string `json:"slug"`
		} `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode products response %s: %v", recorder.Body.String(), err)
	}
	if envelope.StatusCode != 0 {
		t.Fatalf("expected status_code 0, got %d body=%s", envelope.StatusCode, recorder.Body.String())
	}
	slugs := make([]string, 0, len(envelope.Data))
	for _, item := range envelope.Data {
		slugs = append(slugs, item.Slug)
	}
	return slugs
}

// emptyRelatedPosts 是详情接口的关联文章读取桩。
type emptyRelatedPosts struct{}

func (emptyRelatedPosts) ListPostsForProduct(context.Context, uint, int) ([]contentcontract.RelatedPost, error) {
	return nil, nil
}

// TestPublicProductDetailIncludesProductInfo 校验公开商品详情带 product_info。
func TestPublicProductDetailIncludesProductInfo(t *testing.T) {
	gin.SetMode(gin.TestMode)

	dsn := fmt.Sprintf("file:public_product_info_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	if err := db.AutoMigrate(
		&categorydomain.Category{},
		&productdomain.Product{},
		&productdomain.ProductSKU{},
	); err != nil {
		t.Fatalf("auto migrate failed: %v", err)
	}

	productRepo := productgormstore.NewProductStore(db)
	readService := productapplication.NewService(productapplication.Options{Products: productRepo})

	category := categorydomain.Category{Slug: "product-info-cat", NameJSON: jsonmap.JSON{"zh-CN": "分类"}, IsActive: true}
	if err := db.Create(&category).Error; err != nil {
		t.Fatalf("create category failed: %v", err)
	}
	product := productdomain.Product{
		CategoryID:      category.ID,
		Slug:            "product-info-product",
		TitleJSON:       jsonmap.JSON{"zh-CN": "带商品信息的商品"},
		PriceAmount:     money.FromDecimal(decimal.NewFromInt(10)),
		FulfillmentType: "manual",
		IsActive:        true,
		ProductInfoJSON: jsonmap.JSON{
			"zh-CN": map[string]interface{}{
				"notice":      "严禁用于黑灰产。",
				"keep_number": "每 90 天消费 1 英镑可保号",
			},
		},
	}
	if err := db.Create(&product).Error; err != nil {
		t.Fatalf("create product failed: %v", err)
	}

	router := gin.New()
	producthttp.RegisterPublicRoutes(router, producthttp.NewPublicHandler(
		publicFacetProductQueries{read: readService},
		nil, nil, nil, nil, nil, emptyRelatedPosts{},
	))

	request := httptest.NewRequest(http.MethodGet, "/products/product-info-product", nil)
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
	localized, ok := envelope.Data.ProductInfo["zh-CN"].(map[string]interface{})
	if !ok {
		t.Fatalf("expected localized product_info, got %#v", envelope.Data.ProductInfo)
	}
	if localized["notice"] != "严禁用于黑灰产。" {
		t.Fatalf("unexpected notice: %#v", localized)
	}
	if localized["keep_number"] != "每 90 天消费 1 英镑可保号" {
		t.Fatalf("unexpected keep_number: %#v", localized)
	}
}
