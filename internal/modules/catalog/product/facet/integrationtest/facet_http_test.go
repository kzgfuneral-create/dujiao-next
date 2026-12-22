package integrationtest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	productdomain "github.com/dujiao-next/internal/modules/catalog/product/domain"
	facetapp "github.com/dujiao-next/internal/modules/catalog/product/facet/application"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	facetgormstore "github.com/dujiao-next/internal/modules/catalog/product/facet/store/gormstore"
	facethttp "github.com/dujiao-next/internal/modules/catalog/product/facet/transport/http"
	facetpresenter "github.com/dujiao-next/internal/modules/catalog/product/facet/transport/presenter"

	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

// facetRouters 承载公开与后台两组路由（生产里分别挂在 /public 与 /admin 前缀下）。
type facetRouters struct {
	public *gin.Engine
	admin  *gin.Engine
}

// newFacetHTTPRouter 装配公开与后台两组筛选维度路由。
func newFacetHTTPRouter(t *testing.T) (*facetRouters, *facetapp.Service) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	dsn := fmt.Sprintf("file:facet_http_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	// 取值删除前要统计挂载该取值的商品数，因此 products 表必须一起建好。
	if err := db.AutoMigrate(
		&productdomain.Product{},
		&facetdomain.Facet{},
		&facetdomain.FacetValue{},
		&facetdomain.ProductFacetValue{},
	); err != nil {
		t.Fatalf("auto migrate facet schema failed: %v", err)
	}
	store := facetgormstore.New(db)
	service := facetapp.NewService(store, store)

	// 公开与后台分开注册，避免同一个 gin 引擎上出现同路径的重复路由。
	publicRouter := gin.New()
	facethttp.RegisterPublicRoutes(publicRouter, facethttp.NewPublicHandler(service))
	adminRouter := gin.New()
	facethttp.RegisterAdminRoutes(adminRouter, facethttp.NewAdminHandler(service))
	return &facetRouters{public: publicRouter, admin: adminRouter}, service
}

// TestPublicFacetEndpointReturnsContractShape 校验 GET /public/facets 的响应结构。
func TestPublicFacetEndpointReturnsContractShape(t *testing.T) {
	routers, service := newFacetHTTPRouter(t)

	facet, err := service.CreateFacet(facetapp.FacetInput{
		Slug:     "type",
		NameJSON: map[string]interface{}{"zh-CN": "类型", "en-US": "Type"},
	})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	if _, err := service.CreateFacetValue(facetapp.FacetValueInput{
		FacetID:  facet.ID,
		Slug:     "roaming",
		NameJSON: map[string]interface{}{"zh-CN": "漫游上网"},
	}); err != nil {
		t.Fatalf("create value: %v", err)
	}

	request := httptest.NewRequest(http.MethodGet, "/facets", nil)
	recorder := httptest.NewRecorder()
	routers.public.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d body=%s", recorder.Code, recorder.Body.String())
	}

	var envelope struct {
		StatusCode int                           `json:"status_code"`
		Data       facetpresenter.FacetsResponse `json:"data"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode facets response: %v", err)
	}
	if envelope.StatusCode != 0 {
		t.Fatalf("expected status_code 0, got %d", envelope.StatusCode)
	}
	if len(envelope.Data.Facets) != 1 {
		t.Fatalf("expected 1 facet, got %d", len(envelope.Data.Facets))
	}
	got := envelope.Data.Facets[0]
	if got.Slug != "type" || got.Name["zh-CN"] != "类型" {
		t.Fatalf("unexpected facet payload: %#v", got)
	}
	if len(got.Values) != 1 || got.Values[0].Slug != "roaming" {
		t.Fatalf("unexpected facet values: %#v", got.Values)
	}
	if got.Values[0].ProductCount != 0 {
		t.Fatalf("expected product_count 0, got %d", got.Values[0].ProductCount)
	}
}

// TestAdminFacetCRUDRoutes 校验后台维度与取值的 CRUD 全链路与错误码映射。
func TestAdminFacetCRUDRoutes(t *testing.T) {
	routers, _ := newFacetHTTPRouter(t)

	// 创建维度
	body := `{"slug":"type","name":{"zh-CN":"类型"},"icon":"/uploads/type.png","sort_order":10}`
	recorder := doAdminJSON(t, routers, http.MethodPost, "/facets", body)
	if statusCodeOf(t, recorder) != 0 {
		t.Fatalf("create facet expected success, got body=%s", recorder.Body.String())
	}
	var created struct {
		Data facetpresenter.AdminFacet `json:"data"`
	}
	decodeJSON(t, recorder, &created)
	if created.Data.Slug != "type" {
		t.Fatalf("unexpected created facet: %#v", created.Data)
	}
	if created.Data.ID == 0 {
		t.Fatalf("expected facet id, got %#v", created.Data)
	}
	if created.Data.Icon != "/uploads/type.png" {
		t.Fatalf("expected icon, got %#v", created.Data)
	}

	// slug 重复 → status_code 400
	recorder = doAdminJSON(t, routers, http.MethodPost, "/facets", body)
	if statusCodeOf(t, recorder) != http.StatusBadRequest {
		t.Fatalf("duplicate slug expected status_code 400, got body=%s", recorder.Body.String())
	}

	// 非法 slug → status_code 400
	recorder = doAdminJSON(t, routers, http.MethodPost, "/facets", `{"slug":"bad slug","name":{"zh-CN":"x"}}`)
	if statusCodeOf(t, recorder) != http.StatusBadRequest {
		t.Fatalf("invalid slug expected status_code 400, got body=%s", recorder.Body.String())
	}

	// 创建取值
	valueBody := fmt.Sprintf(`{"facet_id":%d,"slug":"roaming","name":{"zh-CN":"漫游上网"}}`, created.Data.ID)
	recorder = doAdminJSON(t, routers, http.MethodPost, "/facet-values", valueBody)
	if statusCodeOf(t, recorder) != 0 {
		t.Fatalf("create value expected success, got body=%s", recorder.Body.String())
	}
	var createdValue struct {
		Data facetpresenter.AdminValue `json:"data"`
	}
	decodeJSON(t, recorder, &createdValue)
	if createdValue.Data.Slug != "roaming" || createdValue.Data.FacetID != created.Data.ID {
		t.Fatalf("unexpected created value: %#v", createdValue.Data)
	}

	// 维度下仍有取值 → 删除维度被拒绝（error.facet_in_use → 400）
	recorder = doAdminJSON(t, routers, http.MethodDelete, fmt.Sprintf("/facets/%d", created.Data.ID), "")
	if statusCodeOf(t, recorder) != http.StatusBadRequest {
		t.Fatalf("delete facet with values expected status_code 400, got body=%s", recorder.Body.String())
	}

	// 取值列表
	recorder = doAdminJSON(t, routers, http.MethodGet, fmt.Sprintf("/facets/%d/values", created.Data.ID), "")
	if statusCodeOf(t, recorder) != 0 {
		t.Fatalf("list values expected success, got body=%s", recorder.Body.String())
	}
	var values struct {
		Data []facetpresenter.AdminValue `json:"data"`
	}
	decodeJSON(t, recorder, &values)
	if len(values.Data) != 1 || values.Data[0].Slug != "roaming" {
		t.Fatalf("unexpected value list: %#v", values.Data)
	}

	// 维度列表（含停用）
	recorder = doAdminJSON(t, routers, http.MethodGet, "/facets", "")
	if statusCodeOf(t, recorder) != 0 {
		t.Fatalf("list facets expected success, got body=%s", recorder.Body.String())
	}
	var facetList struct {
		Data []facetpresenter.AdminFacet `json:"data"`
	}
	decodeJSON(t, recorder, &facetList)
	if len(facetList.Data) != 1 || len(facetList.Data[0].Values) != 1 {
		t.Fatalf("unexpected facet list: %#v", facetList.Data)
	}

	// 删除取值后可以删除维度
	recorder = doAdminJSON(t, routers, http.MethodDelete, fmt.Sprintf("/facet-values/%d", createdValue.Data.ID), "")
	if statusCodeOf(t, recorder) != 0 {
		t.Fatalf("delete value expected success, got body=%s", recorder.Body.String())
	}
	recorder = doAdminJSON(t, routers, http.MethodDelete, fmt.Sprintf("/facets/%d", created.Data.ID), "")
	if statusCodeOf(t, recorder) != 0 {
		t.Fatalf("delete facet expected success, got body=%s", recorder.Body.String())
	}

	// 不存在的维度 → 404
	recorder = doAdminJSON(t, routers, http.MethodDelete, "/facets/999999", "")
	if statusCodeOf(t, recorder) != http.StatusNotFound {
		t.Fatalf("delete missing facet expected status_code 404, got body=%s", recorder.Body.String())
	}

	// 非法 ID → 400
	recorder = doAdminJSON(t, routers, http.MethodDelete, "/facets/abc", "")
	if statusCodeOf(t, recorder) != http.StatusBadRequest {
		t.Fatalf("delete facet with invalid id expected status_code 400, got body=%s", recorder.Body.String())
	}
}

func doAdminJSON(t *testing.T, routers *facetRouters, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()
	routers.admin.ServeHTTP(recorder, request)
	return recorder
}

func statusCodeOf(t *testing.T, recorder *httptest.ResponseRecorder) int {
	t.Helper()
	var envelope struct {
		StatusCode int `json:"status_code"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &envelope); err != nil {
		t.Fatalf("decode response %s: %v", recorder.Body.String(), err)
	}
	return envelope.StatusCode
}

func decodeJSON(t *testing.T, recorder *httptest.ResponseRecorder, target interface{}) {
	t.Helper()
	if err := json.Unmarshal(recorder.Body.Bytes(), target); err != nil {
		t.Fatalf("decode response %s: %v", recorder.Body.String(), err)
	}
}
