package integrationtest

import (
	"fmt"
	"strconv"
	"testing"
	"time"

	catalogproductbootstrap "github.com/dujiao-next/internal/bootstrap/catalogproduct"
	cardsecretdomain "github.com/dujiao-next/internal/modules/cardsecret/domain"
	cardsecretgormstore "github.com/dujiao-next/internal/modules/cardsecret/infrastructure/gormstore"
	cartdomain "github.com/dujiao-next/internal/modules/cart/domain"
	cartgormstore "github.com/dujiao-next/internal/modules/cart/infrastructure/gormstore"
	categorydomain "github.com/dujiao-next/internal/modules/catalog/category/domain"
	categorygormstore "github.com/dujiao-next/internal/modules/catalog/category/infrastructure/gormstore"
	mappingdomain "github.com/dujiao-next/internal/modules/catalog/mapping/domain"
	mappinggormstore "github.com/dujiao-next/internal/modules/catalog/mapping/infrastructure/gormstore"
	productwrite "github.com/dujiao-next/internal/modules/catalog/product/application/write"
	productdomain "github.com/dujiao-next/internal/modules/catalog/product/domain"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	facetgormstore "github.com/dujiao-next/internal/modules/catalog/product/facet/store/gormstore"
	productgormstore "github.com/dujiao-next/internal/modules/catalog/product/store/gormstore"
	memberleveldomain "github.com/dujiao-next/internal/modules/memberlevel/domain"
	memberlevelgormstore "github.com/dujiao-next/internal/modules/memberlevel/infrastructure/gormstore"
	orderdomain "github.com/dujiao-next/internal/modules/order/domain"
	ordergormstore "github.com/dujiao-next/internal/modules/order/infrastructure/gormstore"
	paymentdomain "github.com/dujiao-next/internal/modules/payment/domain"
	paymentgormstore "github.com/dujiao-next/internal/modules/payment/infrastructure/gormstore"
	"github.com/dujiao-next/internal/shared/jsonmap"
	"github.com/glebarez/sqlite"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// newProductWriteFacetServices 装配带筛选维度写入端口的商品服务。
func newProductWriteFacetServices(t *testing.T) (catalogproductbootstrap.Services, *gorm.DB) {
	t.Helper()

	dsn := fmt.Sprintf("file:product_facet_write_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	if err := db.AutoMigrate(
		&categorydomain.Category{},
		&productdomain.Product{},
		&productdomain.ProductSKU{},
		&cardsecretdomain.Secret{},
		&cardsecretdomain.Batch{},
		&memberleveldomain.MemberLevelPrice{},
		&memberleveldomain.UserProductPrice{},
		&cartdomain.Item{},
		&mappingdomain.Mapping{},
		&mappingdomain.SKUMapping{},
		&orderdomain.Order{},
		&orderdomain.OrderItem{},
		&paymentdomain.PaymentChannel{},
		&facetdomain.Facet{},
		&facetdomain.FacetValue{},
		&facetdomain.ProductFacetValue{},
	); err != nil {
		t.Fatalf("auto migrate product facet tables failed: %v", err)
	}

	facetStore := facetgormstore.New(db)
	return catalogproductbootstrap.New(catalogproductbootstrap.Dependencies{
		Products:          productgormstore.NewProductStore(db),
		SKUs:              productgormstore.NewSKUStore(db),
		CardSecrets:       cardsecretgormstore.New(db),
		CardSecretBatches: cardsecretgormstore.NewBatch(db),
		Categories:        categorygormstore.NewCategoryStore(db),
		MemberLevelPrices: memberlevelgormstore.NewPriceStore(db),
		UserPrices:        memberlevelgormstore.NewUserPriceStore(db),
		Carts:             cartgormstore.New(db),
		ProductMappings:   mappinggormstore.NewMappingStore(db),
		Orders:            ordergormstore.New(db, "test-guest-credential-secret-with-32-bytes"),
		PaymentChannels:   paymentgormstore.NewChannelStore(db),
		Facets:            facetStore,
	}), db
}

// createProductWriteFacetFixture 建立一个维度 + 两个取值。
func createProductWriteFacetFixture(t *testing.T, db *gorm.DB) (uint, uint, uint) {
	t.Helper()
	facet := facetdomain.Facet{
		Slug:     "type",
		NameJSON: jsonmap.JSON{"zh-CN": "类型"},
		IsActive: true,
	}
	if err := db.Create(&facet).Error; err != nil {
		t.Fatalf("create facet failed: %v", err)
	}
	roaming := facetdomain.FacetValue{
		FacetID:  facet.ID,
		Slug:     "roaming",
		NameJSON: jsonmap.JSON{"zh-CN": "漫游上网"},
		IsActive: true,
	}
	if err := db.Create(&roaming).Error; err != nil {
		t.Fatalf("create roaming value failed: %v", err)
	}
	dedicated := facetdomain.FacetValue{
		FacetID:  facet.ID,
		Slug:     "dedicated",
		NameJSON: jsonmap.JSON{"zh-CN": "专线网络"},
		IsActive: true,
	}
	if err := db.Create(&dedicated).Error; err != nil {
		t.Fatalf("create dedicated value failed: %v", err)
	}
	return facet.ID, roaming.ID, dedicated.ID
}

// TestProductWriteReplacesFacetValuesAndProductInfo 校验商品写入的
// facet_value_ids / product_info 全量替换语义（契约 §3.5）。
func TestProductWriteReplacesFacetValuesAndProductInfo(t *testing.T) {
	services, db := newProductWriteFacetServices(t)
	_, roamingID, dedicatedID := createProductWriteFacetFixture(t, db)

	category := categorydomain.Category{Slug: "facet-cat", NameJSON: jsonmap.JSON{"zh-CN": "分类"}, IsActive: true}
	if err := db.Create(&category).Error; err != nil {
		t.Fatalf("create category failed: %v", err)
	}

	// 创建商品时带上 facet_value_ids 与 product_info。
	created, err := services.Write.Create(productwrite.CreateProductInput{
		CategoryID:  category.ID,
		Slug:        "facet-write-product",
		TitleJSON:   map[string]interface{}{"zh-CN": "带筛选维度的商品"},
		PriceAmount: decimal.NewFromInt(10),
		ProductInfoJSON: map[string]interface{}{
			"zh-CN": map[string]interface{}{
				"notice": "严禁用于黑灰产。",
				"attributes": []map[string]interface{}{
					{"label": "运营商", "value": "英国 EE"},
				},
			},
		},
		ProductInfoSet: true,
		FacetValueIDs:  &[]uint{roamingID},
	})
	if err != nil {
		t.Fatalf("create product with facets failed: %v", err)
	}

	links := countWriteFacetLinks(t, db, created.ID)
	if links != 1 {
		t.Fatalf("expected 1 facet link after create, got %d", links)
	}
	var stored productdomain.Product
	if err := db.First(&stored, created.ID).Error; err != nil {
		t.Fatalf("reload product failed: %v", err)
	}
	notice, ok := stored.ProductInfoJSON["zh-CN"].(map[string]interface{})
	if !ok {
		t.Fatalf("expected localized product_info, got %#v", stored.ProductInfoJSON)
	}
	if notice["notice"] != "严禁用于黑灰产。" {
		t.Fatalf("unexpected product_info notice: %#v", notice)
	}

	// 传空数组 = 清空关联。
	if _, err := services.Write.Update(strconv.FormatUint(uint64(created.ID), 10), productwrite.CreateProductInput{
		CategoryID:    category.ID,
		Slug:          "facet-write-product",
		TitleJSON:     map[string]interface{}{"zh-CN": "带筛选维度的商品"},
		PriceAmount:   decimal.NewFromInt(10),
		FacetValueIDs: &[]uint{},
	}); err != nil {
		t.Fatalf("update product with empty facet ids failed: %v", err)
	}
	if links := countWriteFacetLinks(t, db, created.ID); links != 0 {
		t.Fatalf("expected 0 facet links after clearing, got %d", links)
	}

	// 不传 facet_value_ids = 保持原值（这里先挂一个，再做一次不带该字段的更新）。
	if _, err := services.Write.Update(strconv.FormatUint(uint64(created.ID), 10), productwrite.CreateProductInput{
		CategoryID:    category.ID,
		Slug:          "facet-write-product",
		TitleJSON:     map[string]interface{}{"zh-CN": "带筛选维度的商品"},
		PriceAmount:   decimal.NewFromInt(10),
		FacetValueIDs: &[]uint{dedicatedID},
	}); err != nil {
		t.Fatalf("update product with facet ids failed: %v", err)
	}
	if _, err := services.Write.Update(strconv.FormatUint(uint64(created.ID), 10), productwrite.CreateProductInput{
		CategoryID:  category.ID,
		Slug:        "facet-write-product",
		TitleJSON:   map[string]interface{}{"zh-CN": "带筛选维度的商品"},
		PriceAmount: decimal.NewFromInt(10),
	}); err != nil {
		t.Fatalf("update product without facet ids failed: %v", err)
	}
	if links := countWriteFacetLinks(t, db, created.ID); links != 1 {
		t.Fatalf("expected facet links to be kept when field is absent, got %d", links)
	}

	// 不传 product_info = 保持原值。
	if err := db.First(&stored, created.ID).Error; err != nil {
		t.Fatalf("reload product failed: %v", err)
	}
	if len(stored.ProductInfoJSON) == 0 {
		t.Fatalf("product_info must be kept when field is absent")
	}

	// 显式传空对象 = 清空。
	if _, err := services.Write.Update(strconv.FormatUint(uint64(created.ID), 10), productwrite.CreateProductInput{
		CategoryID:      category.ID,
		Slug:            "facet-write-product",
		TitleJSON:       map[string]interface{}{"zh-CN": "带筛选维度的商品"},
		PriceAmount:     decimal.NewFromInt(10),
		ProductInfoJSON: map[string]interface{}{},
		ProductInfoSet:  true,
	}); err != nil {
		t.Fatalf("update product with empty product info failed: %v", err)
	}
	if err := db.First(&stored, created.ID).Error; err != nil {
		t.Fatalf("reload product failed: %v", err)
	}
	if len(stored.ProductInfoJSON) != 0 {
		t.Fatalf("expected product_info to be cleared, got %#v", stored.ProductInfoJSON)
	}
}

// TestProductWriteRejectsUnknownFacetValueID 校验提交不存在的取值 ID 会被拒绝。
func TestProductWriteRejectsUnknownFacetValueID(t *testing.T) {
	services, db := newProductWriteFacetServices(t)
	createProductWriteFacetFixture(t, db)

	category := categorydomain.Category{Slug: "facet-cat-invalid", NameJSON: jsonmap.JSON{"zh-CN": "分类"}, IsActive: true}
	if err := db.Create(&category).Error; err != nil {
		t.Fatalf("create category failed: %v", err)
	}

	if _, err := services.Write.Create(productwrite.CreateProductInput{
		CategoryID:    category.ID,
		Slug:          "facet-write-invalid",
		TitleJSON:     map[string]interface{}{"zh-CN": "非法取值"},
		FacetValueIDs: &[]uint{999999},
	}); err == nil {
		t.Fatalf("expected unknown facet value id to be rejected")
	}
}

func countWriteFacetLinks(t *testing.T, db *gorm.DB, productID uint) int64 {
	t.Helper()
	var count int64
	if err := db.Model(&facetdomain.ProductFacetValue{}).
		Where("product_id = ?", productID).
		Count(&count).Error; err != nil {
		t.Fatalf("count product facet links: %v", err)
	}
	return count
}
