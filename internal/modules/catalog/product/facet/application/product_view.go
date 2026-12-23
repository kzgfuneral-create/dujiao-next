package facetapp

import (
	"sort"

	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	"github.com/dujiao-next/internal/shared/jsonmap"
)

// ProductFacet 是商品命中的一个筛选维度及其取值（用于商品详情展示）。
type ProductFacet struct {
	Slug   string              `json:"slug"`
	Name   jsonmap.JSON        `json:"name"`
	Values []ProductFacetValue `json:"values"`
}

// ProductFacetValue 是商品命中的某个筛选取值。
type ProductFacetValue struct {
	Slug string       `json:"slug"`
	Name jsonmap.JSON `json:"name"`
}

// productFacetGroup 是内部排序用的中间结构，保留维度元信息以稳定排序。
type productFacetGroup struct {
	facet  facetdomain.Facet
	values []ProductFacetValue
}

// ListProductFacets 解析商品挂的筛选取值，按维度分组返回。
//
// 维度按 sort_order 排序（同序按 ID），取值按 sort_order 排序（同序按 ID），顺序稳定可预期。
// 未挂任何取值时返回 nil（调用方据此省略响应字段）。
// 维度或取值已停用/软删除时跳过，不出现在结果里。
func (s *Service) ListProductFacets(productID uint) ([]ProductFacet, error) {
	if s.productVals == nil || productID == 0 {
		return nil, nil
	}
	valueIDs, err := s.productVals.ListValueIDsByProduct(productID)
	if err != nil {
		return nil, err
	}
	if len(valueIDs) == 0 {
		return nil, nil
	}
	wanted := make(map[uint]struct{}, len(valueIDs))
	for _, valueID := range valueIDs {
		wanted[valueID] = struct{}{}
	}

	facets, err := s.repository.ListFacets(false)
	if err != nil {
		return nil, err
	}
	groups := make([]productFacetGroup, 0, len(facets))
	for _, facet := range facets {
		if !facet.IsActive {
			continue
		}
		values, err := s.repository.ListFacetValues(facet.ID, false)
		if err != nil {
			return nil, err
		}
		hits := make([]ProductFacetValue, 0, len(values))
		hitOrder := make([]facetdomain.FacetValue, 0, len(values))
		for _, value := range values {
			if !value.IsActive {
				continue
			}
			if _, ok := wanted[value.ID]; !ok {
				continue
			}
			hits = append(hits, ProductFacetValue{Slug: value.Slug, Name: value.NameJSON})
			hitOrder = append(hitOrder, value)
		}
		if len(hits) == 0 {
			continue
		}
		sort.SliceStable(hitOrder, func(i, j int) bool {
			if hitOrder[i].SortOrder != hitOrder[j].SortOrder {
				return hitOrder[i].SortOrder < hitOrder[j].SortOrder
			}
			return hitOrder[i].ID < hitOrder[j].ID
		})
		ordered := make([]ProductFacetValue, 0, len(hitOrder))
		for _, value := range hitOrder {
			ordered = append(ordered, ProductFacetValue{Slug: value.Slug, Name: value.NameJSON})
		}
		hits = ordered
		groups = append(groups, productFacetGroup{facet: facet, values: hits})
	}
	if len(groups) == 0 {
		return nil, nil
	}

	sort.SliceStable(groups, func(i, j int) bool {
		if groups[i].facet.SortOrder != groups[j].facet.SortOrder {
			return groups[i].facet.SortOrder < groups[j].facet.SortOrder
		}
		return groups[i].facet.ID < groups[j].facet.ID
	})

	result := make([]ProductFacet, 0, len(groups))
	for _, group := range groups {
		result = append(result, ProductFacet{
			Slug:   group.facet.Slug,
			Name:   group.facet.NameJSON,
			Values: group.values,
		})
	}
	return result, nil
}
