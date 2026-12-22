package facetapp

import (
	"testing"

	facetcontract "github.com/dujiao-next/internal/modules/catalog/product/facet/contract"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	"github.com/dujiao-next/internal/shared/jsonmap"
)

// ====================  仓储桩  ====================

type repositoryStub struct {
	facets       map[uint]facetdomain.Facet
	values       map[uint]facetdomain.FacetValue
	nextFacetID  uint
	nextValueID  uint
	valueCounts  map[uint]int64
	replacedFor  map[uint][]uint
	deletedValue map[uint]bool
}

func newRepositoryStub() *repositoryStub {
	return &repositoryStub{
		facets:       map[uint]facetdomain.Facet{},
		values:       map[uint]facetdomain.FacetValue{},
		nextFacetID:  1,
		nextValueID:  1,
		valueCounts:  map[uint]int64{},
		replacedFor:  map[uint][]uint{},
		deletedValue: map[uint]bool{},
	}
}

func (stub *repositoryStub) ListFacets(includeInactive bool) ([]facetdomain.Facet, error) {
	result := make([]facetdomain.Facet, 0, len(stub.facets))
	for _, facet := range stub.facets {
		if !includeInactive && !facet.IsActive {
			continue
		}
		result = append(result, facet)
	}
	return result, nil
}

func (stub *repositoryStub) GetFacetByID(id uint) (*facetdomain.Facet, error) {
	facet, ok := stub.facets[id]
	if !ok {
		return nil, nil
	}
	return &facet, nil
}

func (stub *repositoryStub) GetFacetBySlug(slug string) (*facetdomain.Facet, error) {
	for _, facet := range stub.facets {
		if facet.Slug == slug {
			copy := facet
			return &copy, nil
		}
	}
	return nil, nil
}

func (stub *repositoryStub) CreateFacet(item *facetdomain.Facet) error {
	item.ID = stub.nextFacetID
	stub.nextFacetID++
	stub.facets[item.ID] = *item
	return nil
}

func (stub *repositoryStub) UpdateFacet(item *facetdomain.Facet) error {
	stub.facets[item.ID] = *item
	return nil
}

func (stub *repositoryStub) DeleteFacet(id uint) error {
	delete(stub.facets, id)
	return nil
}

func (stub *repositoryStub) CountFacetValues(facetID uint) (int64, error) {
	var count int64
	for _, value := range stub.values {
		if value.FacetID == facetID {
			count++
		}
	}
	return count, nil
}

func (stub *repositoryStub) ListFacetValues(facetID uint, includeInactive bool) ([]facetdomain.FacetValue, error) {
	result := make([]facetdomain.FacetValue, 0)
	for _, value := range stub.values {
		if value.FacetID != facetID {
			continue
		}
		if !includeInactive && !value.IsActive {
			continue
		}
		result = append(result, value)
	}
	return result, nil
}

func (stub *repositoryStub) GetFacetValueByID(id uint) (*facetdomain.FacetValue, error) {
	value, ok := stub.values[id]
	if !ok {
		return nil, nil
	}
	return &value, nil
}

func (stub *repositoryStub) GetFacetValueBySlug(facetID uint, slug string) (*facetdomain.FacetValue, error) {
	for _, value := range stub.values {
		if value.FacetID == facetID && value.Slug == slug {
			copy := value
			return &copy, nil
		}
	}
	return nil, nil
}

func (stub *repositoryStub) CreateFacetValue(item *facetdomain.FacetValue) error {
	item.ID = stub.nextValueID
	stub.nextValueID++
	stub.values[item.ID] = *item
	return nil
}

func (stub *repositoryStub) UpdateFacetValue(item *facetdomain.FacetValue) error {
	stub.values[item.ID] = *item
	return nil
}

func (stub *repositoryStub) DeleteFacetValue(id uint) error {
	stub.deletedValue[id] = true
	delete(stub.values, id)
	return nil
}

func (stub *repositoryStub) ListValueIDsByProduct(productID uint) ([]uint, error) {
	return stub.replacedFor[productID], nil
}

func (stub *repositoryStub) ListValueIDsByProductIDs(productIDs []uint) (map[uint][]uint, error) {
	result := map[uint][]uint{}
	for _, productID := range productIDs {
		if ids, ok := stub.replacedFor[productID]; ok {
			result[productID] = ids
		}
	}
	return result, nil
}

func (stub *repositoryStub) ReplaceProductValues(productID uint, valueIDs []uint) error {
	stub.replacedFor[productID] = valueIDs
	return nil
}

func (stub *repositoryStub) DeleteByProduct(productID uint) error {
	delete(stub.replacedFor, productID)
	return nil
}

func (stub *repositoryStub) CountProductsByValue(valueID uint) (int64, error) {
	return stub.valueCounts[valueID], nil
}

// ====================  测试  ====================

func TestParseSelectionIgnoresInvalidEntries(t *testing.T) {
	selection := ParseSelection("type:roaming,broken,region:,type:roaming,:us,type:dedicated")
	if len(selection) != 1 {
		t.Fatalf("expected only the valid dimension to survive, got %#v", selection)
	}
	if len(selection["type"]) != 2 {
		t.Fatalf("expected type to hold 2 values, got %#v", selection["type"])
	}
	if selection["type"][0] != "roaming" || selection["type"][1] != "dedicated" {
		t.Fatalf("unexpected type selection: %#v", selection["type"])
	}
	if _, ok := selection["region"]; ok {
		t.Fatalf("region: must be ignored, got %#v", selection["region"])
	}
}

func TestParseSelectionEmptyInput(t *testing.T) {
	if selection := ParseSelection("   "); len(selection) != 0 {
		t.Fatalf("expected empty selection, got %#v", selection)
	}
	if selection := ParseSelection(""); len(selection) != 0 {
		t.Fatalf("expected empty selection, got %#v", selection)
	}
}

func TestResolveValueGroupsKeepsORWithinDimensionAndANDAcrossDimensions(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)

	typeFacet, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型"}})
	if err != nil {
		t.Fatalf("create type facet: %v", err)
	}
	roaming, err := service.CreateFacetValue(FacetValueInput{FacetID: typeFacet.ID, Slug: "roaming", NameJSON: map[string]interface{}{"zh-CN": "漫游上网"}})
	if err != nil {
		t.Fatalf("create roaming value: %v", err)
	}
	dedicated, err := service.CreateFacetValue(FacetValueInput{FacetID: typeFacet.ID, Slug: "dedicated", NameJSON: map[string]interface{}{"zh-CN": "专线网络"}})
	if err != nil {
		t.Fatalf("create dedicated value: %v", err)
	}
	regionFacet, err := service.CreateFacet(FacetInput{Slug: "region", NameJSON: map[string]interface{}{"zh-CN": "地区"}})
	if err != nil {
		t.Fatalf("create region facet: %v", err)
	}
	us, err := service.CreateFacetValue(FacetValueInput{FacetID: regionFacet.ID, Slug: "us", NameJSON: map[string]interface{}{"zh-CN": "美国"}})
	if err != nil {
		t.Fatalf("create us value: %v", err)
	}

	groups, err := service.ResolveValueGroupsFromRaw("type:roaming,type:dedicated,region:us")
	if err != nil {
		t.Fatalf("resolve groups: %v", err)
	}
	if len(groups) != 2 {
		t.Fatalf("expected 2 groups, got %#v", groups)
	}
	groupSets := map[string]bool{}
	for _, group := range groups {
		if len(group) == 0 {
			t.Fatalf("group must not be empty")
		}
		for _, valueID := range group {
			groupSets[valueIDToSlug(stub, valueID)] = true
		}
	}
	if !groupSets["roaming"] || !groupSets["dedicated"] || !groupSets["us"] {
		t.Fatalf("unexpected resolved value ids: %#v", groupSets)
	}
	// 同一维度必须落在同一组（组内 OR）。
	bySlug := map[string][]uint{}
	for _, group := range groups {
		for _, valueID := range group {
			slug := valueIDToSlug(stub, valueID)
			bySlug[slug] = group
		}
	}
	if len(bySlug["roaming"]) != 2 || len(bySlug["us"]) != 1 {
		t.Fatalf("expected OR grouping inside one dimension, got %#v", bySlug)
	}
	_ = roaming
	_ = dedicated
	_ = us
}

func TestResolveValueGroupsIgnoresUnknownDimension(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)
	if _, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型"}}); err != nil {
		t.Fatalf("create facet: %v", err)
	}
	groups, err := service.ResolveValueGroupsFromRaw("unknown:whatever")
	if err != nil {
		t.Fatalf("resolve groups: %v", err)
	}
	if len(groups) != 0 {
		t.Fatalf("unknown dimension must be ignored, got %#v", groups)
	}
}

func TestCreateFacetRejectsDuplicateSlug(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)
	if _, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型"}}); err != nil {
		t.Fatalf("create facet: %v", err)
	}
	_, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型2"}})
	if err != facetcontract.ErrSlugExists {
		t.Fatalf("expected ErrSlugExists, got %v", err)
	}
}

func TestCreateFacetRejectsInvalidSlug(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)
	if _, err := service.CreateFacet(FacetInput{Slug: "  "}); err != facetcontract.ErrInvalid {
		t.Fatalf("expected ErrInvalid for empty slug, got %v", err)
	}
	if _, err := service.CreateFacet(FacetInput{Slug: "bad slug!"}); err != facetcontract.ErrInvalid {
		t.Fatalf("expected ErrInvalid for malformed slug, got %v", err)
	}
}

func TestDeleteFacetRejectsWhenValuesRemain(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)
	facet, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型"}})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	if _, err := service.CreateFacetValue(FacetValueInput{FacetID: facet.ID, Slug: "roaming", NameJSON: map[string]interface{}{"zh-CN": "漫游"}}); err != nil {
		t.Fatalf("create value: %v", err)
	}
	if err := service.DeleteFacet(facet.ID); err != facetcontract.ErrInUse {
		t.Fatalf("expected ErrInUse, got %v", err)
	}
}

func TestDeleteFacetValueRejectsWhenAttachedToProduct(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)
	facet, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型"}})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	value, err := service.CreateFacetValue(FacetValueInput{FacetID: facet.ID, Slug: "roaming", NameJSON: map[string]interface{}{"zh-CN": "漫游"}})
	if err != nil {
		t.Fatalf("create value: %v", err)
	}
	stub.valueCounts[value.ID] = 3
	if err := service.DeleteFacetValue(value.ID); err != facetcontract.ErrInUse {
		t.Fatalf("expected ErrInUse, got %v", err)
	}
}

func TestReplaceProductValuesValidatesValueIDs(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)
	facet, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型"}})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	value, err := service.CreateFacetValue(FacetValueInput{FacetID: facet.ID, Slug: "roaming", NameJSON: map[string]interface{}{"zh-CN": "漫游"}})
	if err != nil {
		t.Fatalf("create value: %v", err)
	}
	if err := service.ReplaceProductValues(9, []uint{value.ID, value.ID, 0}); err != nil {
		t.Fatalf("replace values: %v", err)
	}
	replaced := stub.replacedFor[9]
	if len(replaced) != 1 || replaced[0] != value.ID {
		t.Fatalf("expected deduplicated value ids, got %#v", replaced)
	}
	if err := service.ReplaceProductValues(9, []uint{9999}); err == nil {
		t.Fatalf("expected unknown value id to be rejected")
	}
}

func TestListActiveFacetsSkipsInactive(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)
	facet, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型"}})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	if _, err := service.CreateFacetValue(FacetValueInput{FacetID: facet.ID, Slug: "roaming", NameJSON: map[string]interface{}{"zh-CN": "漫游"}}); err != nil {
		t.Fatalf("create value: %v", err)
	}
	if _, err := service.SetFacetActive(facet.ID, false); err != nil {
		t.Fatalf("deactivate facet: %v", err)
	}
	active, err := service.ListActiveFacets()
	if err != nil {
		t.Fatalf("list active facets: %v", err)
	}
	if len(active) != 0 {
		t.Fatalf("expected no active facets, got %#v", active)
	}
	all, err := service.ListFacets(true)
	if err != nil {
		t.Fatalf("list facets: %v", err)
	}
	if len(all) != 1 || len(all[0].Values) != 1 {
		t.Fatalf("expected 1 facet with 1 value, got %#v", all)
	}
}

func TestValidateFacetValueIDsReturnsUniqueIDs(t *testing.T) {
	stub := newRepositoryStub()
	service := NewService(stub, stub)
	facet, err := service.CreateFacet(FacetInput{Slug: "type", NameJSON: map[string]interface{}{"zh-CN": "类型"}})
	if err != nil {
		t.Fatalf("create facet: %v", err)
	}
	value, err := service.CreateFacetValue(FacetValueInput{FacetID: facet.ID, Slug: "roaming", NameJSON: map[string]interface{}{"zh-CN": "漫游"}})
	if err != nil {
		t.Fatalf("create value: %v", err)
	}
	ids, err := service.ValidateFacetValueIDs([]uint{value.ID, value.ID})
	if err != nil {
		t.Fatalf("validate: %v", err)
	}
	if len(ids) != 1 || ids[0] != value.ID {
		t.Fatalf("expected unique ids, got %#v", ids)
	}
}

func TestParseFacetID(t *testing.T) {
	if id, err := ParseFacetID("12"); err != nil || id != 12 {
		t.Fatalf("expected 12, got %d err=%v", id, err)
	}
	if _, err := ParseFacetID("0"); err != facetcontract.ErrInvalid {
		t.Fatalf("expected ErrInvalid, got %v", err)
	}
	if _, err := ParseFacetID("abc"); err != facetcontract.ErrInvalid {
		t.Fatalf("expected ErrInvalid, got %v", err)
	}
}

func valueIDToSlug(stub *repositoryStub, id uint) string {
	value, ok := stub.values[id]
	if !ok {
		return ""
	}
	return value.Slug
}

var _ = jsonmap.JSON{}
