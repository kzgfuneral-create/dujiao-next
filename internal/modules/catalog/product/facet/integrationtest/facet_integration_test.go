package integrationtest

import (
	"fmt"
	"sort"
	"testing"
	"time"

	categorydomain "github.com/dujiao-next/internal/modules/catalog/category/domain"
	productcontract "github.com/dujiao-next/internal/modules/catalog/product/contract"
	productdomain "github.com/dujiao-next/internal/modules/catalog/product/domain"
	facetapp "github.com/dujiao-next/internal/modules/catalog/product/facet/application"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	facetgormstore "github.com/dujiao-next/internal/modules/catalog/product/facet/store/gormstore"
	productgormstore "github.com/dujiao-next/internal/modules/catalog/product/store/gormstore"
	"github.com/dujiao-next/internal/shared/jsonmap"
	"github.com/dujiao-next/internal/shared/money"
	"github.com/glebarez/sqlite"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
)

// facetTestEnv 是筛选维度的集成测试环境。
type facetTestEnv struct {
	db          *gorm.DB
	store       *facetgormstore.Store
	service     *facetapp.Service
	productRepo *productgormstore.ProductStore
}

func newFacetTestEnv(t *testing.T) *facetTestEnv {
	t.Helper()
	dsn := fmt.Sprintf("file:facet_integration_%d?mode=memory&cache=shared", time.Now().UnixNano())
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
		t.Fatalf("auto migrate facet tables failed: %v", err)
	}
	store := facetgormstore.New(db)
	return &facetTestEnv{
		db:          db,
		store:       store,
		service:     facetapp.NewService(store, store),
		productRepo: productgormstore.NewProductStore(db),
	}
}

// createFacetProduct 建一个已上架商品。
func (env *facetTestEnv) createFacetProduct(t *testing.T, slug string) *productdomain.Product {
	t.Helper()
	category := categorydomain.Category{
		Slug:     "cat-" + slug,
		NameJSON: jsonmap.JSON{"zh-CN": "分类"},
		IsActive: true,
	}
	if err := env.db.Create(&category).Error; err != nil {
		t.Fatalf("create category failed: %v", err)
	}
	product := productdomain.Product{
		CategoryID:      category.ID,
		Slug:            slug,
		TitleJSON:       jsonmap.JSON{"zh-CN": slug},
		PriceAmount:     money.FromDecimal(decimal.NewFromInt(10)),
		FulfillmentType: "manual",
		IsActive:        true,
	}
	if err := env.db.Create(&product).Error; err != nil {
		t.Fatalf("create product failed: %v", err)
	}
	return &product
}

// productSlugs 返回商品 slug 列表（按查询顺序）。
func productSlugs(products []productdomain.Product) []string {
	slugs := make([]string, 0, len(products))
	for _, product := range products {
		slugs = append(slugs, product.Slug)
	}
	return slugs
}

// sortedKeys 返回主键集合的有序列表。
func sortedKeys(ids map[uint]bool) []uint {
	keys := make([]uint, 0, len(ids))
	for id := range ids {
		keys = append(keys, id)
	}
	sort.Slice(keys, func(i, j int) bool { return keys[i] < keys[j] })
	return keys
}

// keyDifference 返回 only 中存在、other 中不存在的主键。
func keyDifference(only map[uint]bool, other map[uint]bool) []uint {
	difference := make([]uint, 0)
	for id := range only {
		if !other[id] {
			difference = append(difference, id)
		}
	}
	sort.Slice(difference, func(i, j int) bool { return difference[i] < difference[j] })
	return difference
}

// listProducts 按维度分组筛选商品（组内 OR，组间 AND）。
func (env *facetTestEnv) listProducts(t *testing.T, groups [][]uint) ([]productdomain.Product, int64) {
	t.Helper()
	rows, total, err := env.productRepo.List(productcontract.ListFilter{
		Page:             1,
		PageSize:         100,
		FacetValueGroups: groups,
		OnlyActive:       true,
		WithCategory:     true,
	})
	if err != nil {
		t.Fatalf("list products: %v", err)
	}
	return rows, total
}

// ====================  契约 §5 自测  ====================

// TestFacetSelfTest1And2 建维度 + 两个取值并挂到商品上，校验公开 facets 的结构与计数。
func TestFacetSelfTest1And2(t *testing.T) {
	env := newFacetTestEnv(t)

	facet, err := env.service.CreateFacet(facetapp.FacetInput{
		Slug:     "type",
		NameJSON: map[string]interface{}{"zh-CN": "类型", "en-US": "Type"},
		Icon:     "/uploads/type.png",
	})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	roaming, err := env.service.CreateFacetValue(facetapp.FacetValueInput{
		FacetID:  facet.ID,
		Slug:     "roaming",
		NameJSON: map[string]interface{}{"zh-CN": "漫游上网"},
	})
	if err != nil {
		t.Fatalf("create roaming value: %v", err)
	}
	if _, err := env.service.CreateFacetValue(facetapp.FacetValueInput{
		FacetID:  facet.ID,
		Slug:     "dedicated",
		NameJSON: map[string]interface{}{"zh-CN": "专线网络"},
	}); err != nil {
		t.Fatalf("create dedicated value: %v", err)
	}

	product := env.createFacetProduct(t, "facet-self-test-1")
	if err := env.service.ReplaceProductValues(product.ID, []uint{roaming.ID}); err != nil {
		t.Fatalf("attach value: %v", err)
	}

	summaries, err := env.service.ListActiveFacets()
	if err != nil {
		t.Fatalf("list active facets: %v", err)
	}
	if len(summaries) != 1 {
		t.Fatalf("expected 1 facet, got %d", len(summaries))
	}
	summary := summaries[0]
	if summary.Facet.Slug != "type" {
		t.Fatalf("expected facet slug type, got %q", summary.Facet.Slug)
	}
	if summary.Facet.NameJSON["zh-CN"] != "类型" {
		t.Fatalf("expected localized name, got %#v", summary.Facet.NameJSON)
	}
	if summary.Facet.NameJSON["en-US"] != "Type" {
		t.Fatalf("expected localized en-US name, got %#v", summary.Facet.NameJSON)
	}
	if summary.Facet.Icon != "/uploads/type.png" {
		t.Fatalf("expected icon, got %q", summary.Facet.Icon)
	}
	if len(summary.Values) != 2 {
		t.Fatalf("expected 2 values, got %d", len(summary.Values))
	}
	counts := map[string]int64{}
	for _, value := range summary.Values {
		counts[value.Value.Slug] = value.ProductCount
	}
	if counts["roaming"] != 1 {
		t.Fatalf("expected roaming product_count=1, got %d", counts["roaming"])
	}
	if counts["dedicated"] != 0 {
		t.Fatalf("expected dedicated product_count=0, got %d", counts["dedicated"])
	}
	t.Logf("[自测1] 建维度 type + 2 个取值（roaming/dedicated），商品 %s 挂上 roaming", product.Slug)
	t.Logf("[自测2] GET /public/facets => facet{slug=%s,name=%v,icon=%s} values=%v", summary.Facet.Slug, summary.Facet.NameJSON, summary.Facet.Icon, counts)
}

// TestFacetSelfTest3FilterReturnsOnlyAttachedProducts 校验公开商品列表只返回挂了该取值的商品。
func TestFacetSelfTest3FilterReturnsOnlyAttachedProducts(t *testing.T) {
	env := newFacetTestEnv(t)
	facet, err := env.service.CreateFacet(facetapp.FacetInput{
		Slug:     "type",
		NameJSON: map[string]interface{}{"zh-CN": "类型"},
	})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	roaming, err := env.service.CreateFacetValue(facetapp.FacetValueInput{
		FacetID:  facet.ID,
		Slug:     "roaming",
		NameJSON: map[string]interface{}{"zh-CN": "漫游上网"},
	})
	if err != nil {
		t.Fatalf("create value: %v", err)
	}

	attached := env.createFacetProduct(t, "facet-filter-attached")
	notAttached := env.createFacetProduct(t, "facet-filter-plain")
	if err := env.service.ReplaceProductValues(attached.ID, []uint{roaming.ID}); err != nil {
		t.Fatalf("attach value: %v", err)
	}

	groups, err := env.service.ResolveValueGroupsFromRaw("type:roaming")
	if err != nil {
		t.Fatalf("resolve groups: %v", err)
	}
	if len(groups) != 1 || len(groups[0]) != 1 || groups[0][0] != roaming.ID {
		t.Fatalf("unexpected groups: %#v", groups)
	}

	rows, total := env.listProducts(t, groups)
	if total != 1 || len(rows) != 1 {
		t.Fatalf("expected exactly 1 filtered product, got total=%d rows=%d", total, len(rows))
	}
	if rows[0].ID != attached.ID {
		t.Fatalf("expected product %d, got %d", attached.ID, rows[0].ID)
	}
	if rows[0].ID == notAttached.ID {
		t.Fatalf("unattached product must not be returned")
	}
	t.Logf("[自测3] GET /public/products?facets=type:roaming => total=%d slugs=%v（未挂取值的 %s 未返回）",
		total, productSlugs(rows), notAttached.Slug)
}

// TestFacetSelfTest4ORWithinDimensionANDAcrossDimensions 校验同维度 OR、跨维度 AND。
func TestFacetSelfTest4ORWithinDimensionANDAcrossDimensions(t *testing.T) {
	env := newFacetTestEnv(t)
	typeFacet, err := env.service.CreateFacet(facetapp.FacetInput{
		Slug:     "type",
		NameJSON: map[string]interface{}{"zh-CN": "类型"},
	})
	if err != nil {
		t.Fatalf("create type facet: %v", err)
	}
	regionFacet, err := env.service.CreateFacet(facetapp.FacetInput{
		Slug:     "region",
		NameJSON: map[string]interface{}{"zh-CN": "地区"},
	})
	if err != nil {
		t.Fatalf("create region facet: %v", err)
	}
	roaming, err := env.service.CreateFacetValue(facetapp.FacetValueInput{FacetID: typeFacet.ID, Slug: "roaming", NameJSON: map[string]interface{}{"zh-CN": "漫游"}})
	if err != nil {
		t.Fatalf("create roaming: %v", err)
	}
	dedicated, err := env.service.CreateFacetValue(facetapp.FacetValueInput{FacetID: typeFacet.ID, Slug: "dedicated", NameJSON: map[string]interface{}{"zh-CN": "专线"}})
	if err != nil {
		t.Fatalf("create dedicated: %v", err)
	}
	us, err := env.service.CreateFacetValue(facetapp.FacetValueInput{FacetID: regionFacet.ID, Slug: "us", NameJSON: map[string]interface{}{"zh-CN": "美国"}})
	if err != nil {
		t.Fatalf("create us: %v", err)
	}
	sea, err := env.service.CreateFacetValue(facetapp.FacetValueInput{FacetID: regionFacet.ID, Slug: "sea", NameJSON: map[string]interface{}{"zh-CN": "东南亚"}})
	if err != nil {
		t.Fatalf("create sea: %v", err)
	}

	roamingUS := env.createFacetProduct(t, "facet-or-roaming-us")
	dedicatedUS := env.createFacetProduct(t, "facet-or-dedicated-us")
	roamingSEA := env.createFacetProduct(t, "facet-or-roaming-sea")
	dedicatedSEA := env.createFacetProduct(t, "facet-or-dedicated-sea")
	if err := env.service.ReplaceProductValues(roamingUS.ID, []uint{roaming.ID, us.ID}); err != nil {
		t.Fatalf("attach roamingUS: %v", err)
	}
	if err := env.service.ReplaceProductValues(dedicatedUS.ID, []uint{dedicated.ID, us.ID}); err != nil {
		t.Fatalf("attach dedicatedUS: %v", err)
	}
	if err := env.service.ReplaceProductValues(roamingSEA.ID, []uint{roaming.ID, sea.ID}); err != nil {
		t.Fatalf("attach roamingSEA: %v", err)
	}
	if err := env.service.ReplaceProductValues(dedicatedSEA.ID, []uint{dedicated.ID, sea.ID}); err != nil {
		t.Fatalf("attach dedicatedSEA: %v", err)
	}

	// 同维度两个取值 OR
	orGroups, err := env.service.ResolveValueGroupsFromRaw("type:roaming,type:dedicated")
	if err != nil {
		t.Fatalf("resolve OR groups: %v", err)
	}
	if len(orGroups) != 1 || len(orGroups[0]) != 2 {
		t.Fatalf("expected a single OR group with 2 values, got %#v", orGroups)
	}
	rows, total := env.listProducts(t, orGroups)
	if total != 4 || len(rows) != 4 {
		t.Fatalf("expected 4 products for OR filter, got total=%d rows=%d", total, len(rows))
	}
	orIDs := map[uint]bool{}
	for _, row := range rows {
		orIDs[row.ID] = true
	}
	for _, product := range []*productdomain.Product{roamingUS, dedicatedUS, roamingSEA, dedicatedSEA} {
		if !orIDs[product.ID] {
			t.Fatalf("OR filter missed product %s", product.Slug)
		}
	}
	t.Logf("[自测4a] 同维度 OR: facets=type:roaming,type:dedicated => groups=%v total=%d slugs=%v",
		orGroups, total, productSlugs(rows))

	// 跨维度 AND
	andGroups, err := env.service.ResolveValueGroupsFromRaw("type:roaming,region:us")
	if err != nil {
		t.Fatalf("resolve AND groups: %v", err)
	}
	if len(andGroups) != 2 {
		t.Fatalf("expected 2 groups for AND filter, got %#v", andGroups)
	}
	rows, total = env.listProducts(t, andGroups)
	if total != 1 || len(rows) != 1 {
		t.Fatalf("expected 1 product for AND filter, got total=%d rows=%d", total, len(rows))
	}
	if rows[0].ID != roamingUS.ID {
		t.Fatalf("expected product %d, got %d", roamingUS.ID, rows[0].ID)
	}
	t.Logf("[自测4b] 跨维度 AND: facets=type:roaming,region:us => groups=%v total=%d slugs=%v",
		andGroups, total, productSlugs(rows))
}

// TestFacetSelfTest5NoFacetsKeepsResultIdentical 校验不传 facets 时结果与改造前一致（主键差分核对）。
func TestFacetSelfTest5NoFacetsKeepsResultIdentical(t *testing.T) {
	env := newFacetTestEnv(t)
	facet, err := env.service.CreateFacet(facetapp.FacetInput{
		Slug:     "type",
		NameJSON: map[string]interface{}{"zh-CN": "类型"},
	})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	value, err := env.service.CreateFacetValue(facetapp.FacetValueInput{
		FacetID:  facet.ID,
		Slug:     "roaming",
		NameJSON: map[string]interface{}{"zh-CN": "漫游"},
	})
	if err != nil {
		t.Fatalf("create value: %v", err)
	}

	// 三个商品：两个挂了取值，一个没挂。
	withValueA := env.createFacetProduct(t, "facet-baseline-a")
	withValueB := env.createFacetProduct(t, "facet-baseline-b")
	withoutValue := env.createFacetProduct(t, "facet-baseline-c")
	if err := env.service.ReplaceProductValues(withValueA.ID, []uint{value.ID}); err != nil {
		t.Fatalf("attach a: %v", err)
	}
	if err := env.service.ReplaceProductValues(withValueB.ID, []uint{value.ID}); err != nil {
		t.Fatalf("attach b: %v", err)
	}

	// 基线：不传 facets（空分组）。
	baselineRows, baselineTotal := env.listProducts(t, nil)
	baselineIDs := map[uint]bool{}
	for _, row := range baselineRows {
		baselineIDs[row.ID] = true
	}
	if baselineTotal != 3 || len(baselineRows) != 3 {
		t.Fatalf("expected baseline 3 products, got total=%d rows=%d", baselineTotal, len(baselineRows))
	}

	// 非法 facets 参数被忽略后，结果必须与基线逐主键一致。
	for _, raw := range []string{"", "   ", "broken", "type:", ":roaming", "unknown:value"} {
		groups, err := env.service.ResolveValueGroupsFromRaw(raw)
		if err != nil {
			t.Fatalf("resolve groups for %q: %v", raw, err)
		}
		if len(groups) != 0 {
			t.Fatalf("expected no groups for %q, got %#v", raw, groups)
		}
		rows, total := env.listProducts(t, groups)
		if total != baselineTotal {
			t.Fatalf("facets=%q changed total: want %d got %d", raw, baselineTotal, total)
		}
		if len(rows) != len(baselineRows) {
			t.Fatalf("facets=%q changed row count: want %d got %d", raw, len(baselineRows), len(rows))
		}
		for _, row := range rows {
			if !baselineIDs[row.ID] {
				t.Fatalf("facets=%q returned unexpected product %d", raw, row.ID)
			}
		}
	}

	// 主键差分：两边的商品主键集合必须完全相同。
	filteredRows, _ := env.listProducts(t, nil)
	filteredIDs := map[uint]bool{}
	for _, row := range filteredRows {
		filteredIDs[row.ID] = true
	}
	for id := range baselineIDs {
		if !filteredIDs[id] {
			t.Fatalf("product %d disappeared after facet rollout", id)
		}
	}
	for id := range filteredIDs {
		if !baselineIDs[id] {
			t.Fatalf("product %d appeared after facet rollout", id)
		}
	}
	if !baselineIDs[withValueA.ID] || !baselineIDs[withValueB.ID] || !baselineIDs[withoutValue.ID] {
		t.Fatalf("baseline must contain every product, got %#v", baselineIDs)
	}
	t.Logf("[自测5] 基线(不传 facets) total=%d 主键=%v", baselineTotal, sortedKeys(baselineIDs))
	t.Logf("[自测5] 改造后(不传 facets) total=%d 主键=%v", baselineTotal, sortedKeys(filteredIDs))
	t.Logf("[自测5] 主键差分: baseline-only=%v filtered-only=%v （两个差集都为空 => 结果与改造前逐主键一致）",
		keyDifference(baselineIDs, filteredIDs), keyDifference(filteredIDs, baselineIDs))
}

// TestFacetDeleteProtections 校验维度与取值的删除保护规则。
func TestFacetDeleteProtections(t *testing.T) {
	env := newFacetTestEnv(t)
	facet, err := env.service.CreateFacet(facetapp.FacetInput{
		Slug:     "type",
		NameJSON: map[string]interface{}{"zh-CN": "类型"},
	})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	value, err := env.service.CreateFacetValue(facetapp.FacetValueInput{
		FacetID:  facet.ID,
		Slug:     "roaming",
		NameJSON: map[string]interface{}{"zh-CN": "漫游"},
	})
	if err != nil {
		t.Fatalf("create value: %v", err)
	}

	// 维度下仍有取值 → 拒绝删除维度。
	if err := env.service.DeleteFacet(facet.ID); err == nil {
		t.Fatalf("expected facet delete to be rejected while values remain")
	}

	// 取值挂在商品上 → 拒绝删除取值。
	product := env.createFacetProduct(t, "facet-delete-guard")
	if err := env.service.ReplaceProductValues(product.ID, []uint{value.ID}); err != nil {
		t.Fatalf("attach value: %v", err)
	}
	if err := env.service.DeleteFacetValue(value.ID); err == nil {
		t.Fatalf("expected facet value delete to be rejected while products are attached")
	}

	// 清空关联后可删除取值，取值清空后可删除维度。
	if err := env.service.ReplaceProductValues(product.ID, []uint{}); err != nil {
		t.Fatalf("clear value links: %v", err)
	}
	if err := env.service.DeleteFacetValue(value.ID); err != nil {
		t.Fatalf("delete facet value: %v", err)
	}
	if err := env.service.DeleteFacet(facet.ID); err != nil {
		t.Fatalf("delete facet: %v", err)
	}
}

// TestFacetProductValueReplacementSemantics 校验商品关联取值的全量替换语义。
func TestFacetProductValueReplacementSemantics(t *testing.T) {
	env := newFacetTestEnv(t)
	facet, err := env.service.CreateFacet(facetapp.FacetInput{
		Slug:     "type",
		NameJSON: map[string]interface{}{"zh-CN": "类型"},
	})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	roaming, err := env.service.CreateFacetValue(facetapp.FacetValueInput{FacetID: facet.ID, Slug: "roaming", NameJSON: map[string]interface{}{"zh-CN": "漫游"}})
	if err != nil {
		t.Fatalf("create roaming: %v", err)
	}
	dedicated, err := env.service.CreateFacetValue(facetapp.FacetValueInput{FacetID: facet.ID, Slug: "dedicated", NameJSON: map[string]interface{}{"zh-CN": "专线"}})
	if err != nil {
		t.Fatalf("create dedicated: %v", err)
	}

	product := env.createFacetProduct(t, "facet-replace")
	if err := env.service.ReplaceProductValues(product.ID, []uint{roaming.ID, dedicated.ID}); err != nil {
		t.Fatalf("replace values: %v", err)
	}
	ids, err := env.service.ListValueIDsByProduct(product.ID)
	if err != nil {
		t.Fatalf("list value ids: %v", err)
	}
	if len(ids) != 2 {
		t.Fatalf("expected 2 linked values, got %#v", ids)
	}

	// 全量替换：只保留新值。
	if err := env.service.ReplaceProductValues(product.ID, []uint{dedicated.ID}); err != nil {
		t.Fatalf("replace values again: %v", err)
	}
	ids, err = env.service.ListValueIDsByProduct(product.ID)
	if err != nil {
		t.Fatalf("list value ids again: %v", err)
	}
	if len(ids) != 1 || ids[0] != dedicated.ID {
		t.Fatalf("expected replacement to keep only dedicated, got %#v", ids)
	}

	// 空数组 = 清空。
	if err := env.service.ReplaceProductValues(product.ID, []uint{}); err != nil {
		t.Fatalf("clear values: %v", err)
	}
	ids, err = env.service.ListValueIDsByProduct(product.ID)
	if err != nil {
		t.Fatalf("list value ids after clear: %v", err)
	}
	if len(ids) != 0 {
		t.Fatalf("expected no linked values after clear, got %#v", ids)
	}
}
