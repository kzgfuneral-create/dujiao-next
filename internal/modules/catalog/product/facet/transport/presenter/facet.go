package facetpresenter

import (
	facetapp "github.com/dujiao-next/internal/modules/catalog/product/facet/application"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	"github.com/dujiao-next/internal/shared/jsonmap"
)

// Facet 是公开筛选维度响应。
type Facet struct {
	ID        uint         `json:"id"`
	Slug      string       `json:"slug"`
	Name      jsonmap.JSON `json:"name"`
	Icon      string       `json:"icon"`
	SortOrder int          `json:"sort_order"`
	Values    []Value      `json:"values"`
}

// Value 是公开筛选取值响应。
type Value struct {
	ID           uint         `json:"id"`
	Slug         string       `json:"slug"`
	Name         jsonmap.JSON `json:"name"`
	SortOrder    int          `json:"sort_order"`
	ProductCount int64        `json:"product_count"`
}

// AdminFacet 是后台筛选维度响应（含停用维度与取值）。
type AdminFacet struct {
	ID        uint         `json:"id"`
	Slug      string       `json:"slug"`
	Name      jsonmap.JSON `json:"name"`
	Icon      string       `json:"icon"`
	SortOrder int          `json:"sort_order"`
	IsActive  bool         `json:"is_active"`
	Values    []AdminValue `json:"values"`
}

// AdminValue 是后台筛选取值响应。
type AdminValue struct {
	ID           uint         `json:"id"`
	FacetID      uint         `json:"facet_id"`
	Slug         string       `json:"slug"`
	Name         jsonmap.JSON `json:"name"`
	SortOrder    int          `json:"sort_order"`
	IsActive     bool         `json:"is_active"`
	ProductCount int64        `json:"product_count"`
}

// FacetsResponse 是公开 facets 接口的响应体。
type FacetsResponse struct {
	Facets []Facet `json:"facets"`
}

// NewFacet 构造公开维度响应。
func NewFacet(summary facetapp.FacetSummary) Facet {
	values := make([]Value, 0, len(summary.Values))
	for _, item := range summary.Values {
		values = append(values, NewValue(item))
	}
	return Facet{
		ID:        summary.Facet.ID,
		Slug:      summary.Facet.Slug,
		Name:      summary.Facet.NameJSON,
		Icon:      summary.Facet.Icon,
		SortOrder: summary.Facet.SortOrder,
		Values:    values,
	}
}

// NewValue 构造公开取值响应。
func NewValue(summary facetapp.FacetValueSummary) Value {
	return Value{
		ID:           summary.Value.ID,
		Slug:         summary.Value.Slug,
		Name:         summary.Value.NameJSON,
		SortOrder:    summary.Value.SortOrder,
		ProductCount: summary.ProductCount,
	}
}

// ListFacets 构造公开维度列表。
func ListFacets(summaries []facetapp.FacetSummary) FacetsResponse {
	facets := make([]Facet, 0, len(summaries))
	for _, summary := range summaries {
		facets = append(facets, NewFacet(summary))
	}
	return FacetsResponse{Facets: facets}
}

// NewAdminFacet 构造后台维度响应。
func NewAdminFacet(summary facetapp.FacetSummary) AdminFacet {
	values := make([]AdminValue, 0, len(summary.Values))
	for _, item := range summary.Values {
		values = append(values, NewAdminValue(item))
	}
	return AdminFacet{
		ID:        summary.Facet.ID,
		Slug:      summary.Facet.Slug,
		Name:      summary.Facet.NameJSON,
		Icon:      summary.Facet.Icon,
		SortOrder: summary.Facet.SortOrder,
		IsActive:  summary.Facet.IsActive,
		Values:    values,
	}
}

// NewAdminValue 构造后台取值响应。
func NewAdminValue(summary facetapp.FacetValueSummary) AdminValue {
	return AdminValue{
		ID:           summary.Value.ID,
		FacetID:      summary.Value.FacetID,
		Slug:         summary.Value.Slug,
		Name:         summary.Value.NameJSON,
		SortOrder:    summary.Value.SortOrder,
		IsActive:     summary.Value.IsActive,
		ProductCount: summary.ProductCount,
	}
}

// ListAdminFacets 构造后台维度列表。
func ListAdminFacets(summaries []facetapp.FacetSummary) []AdminFacet {
	facets := make([]AdminFacet, 0, len(summaries))
	for _, summary := range summaries {
		facets = append(facets, NewAdminFacet(summary))
	}
	return facets
}

// ListAdminValues 构造后台取值列表。
func ListAdminValues(summaries []facetapp.FacetValueSummary) []AdminValue {
	values := make([]AdminValue, 0, len(summaries))
	for _, summary := range summaries {
		values = append(values, NewAdminValue(summary))
	}
	return values
}

// AdminFacetOf 从维度模型构造后台维度响应（不含取值）。
func AdminFacetOf(facet *facetdomain.Facet) AdminFacet {
	if facet == nil {
		return AdminFacet{}
	}
	return AdminFacet{
		ID:        facet.ID,
		Slug:      facet.Slug,
		Name:      facet.NameJSON,
		Icon:      facet.Icon,
		SortOrder: facet.SortOrder,
		IsActive:  facet.IsActive,
		Values:    []AdminValue{},
	}
}

// AdminValueOf 从取值模型构造后台取值响应。
func AdminValueOf(value *facetdomain.FacetValue) AdminValue {
	if value == nil {
		return AdminValue{}
	}
	return AdminValue{
		ID:        value.ID,
		FacetID:   value.FacetID,
		Slug:      value.Slug,
		Name:      value.NameJSON,
		SortOrder: value.SortOrder,
		IsActive:  value.IsActive,
	}
}
