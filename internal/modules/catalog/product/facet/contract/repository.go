package facetcontract

import (
	"errors"

	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
)

// 筛选维度与取值相关的稳定错误 identity。
var (
	// ErrNotFound 维度或取值不存在。
	ErrNotFound = errors.New("facet not found")
	// ErrSlugExists 维度或取值 slug 重复。
	ErrSlugExists = errors.New("facet slug exists")
	// ErrInUse 维度下仍有取值，或取值仍挂在商品上。
	ErrInUse = errors.New("facet in use")
	// ErrInvalid 参数非法（slug 为空、facet_id 为 0、取值 ID 不存在）。
	ErrInvalid = errors.New("facet invalid")
	// ErrValueNotFound 提交的筛选取值 ID 不存在。
	ErrValueNotFound = errors.New("facet value not found")
)

// Selection 是维度筛选的原始选择：维度 slug → 该维度下选中的取值 slug 列表。
//
// 语义：同一维度内是 OR（取值 slug 列表），不同维度之间是 AND（map 的多个 key）。
type Selection map[string][]string

// Repository 是筛选维度与取值的持久化端口。
type Repository interface {
	ListFacets(includeInactive bool) ([]facetdomain.Facet, error)
	GetFacetByID(id uint) (*facetdomain.Facet, error)
	GetFacetBySlug(slug string) (*facetdomain.Facet, error)
	CreateFacet(item *facetdomain.Facet) error
	UpdateFacet(item *facetdomain.Facet) error
	DeleteFacet(id uint) error
	CountFacetValues(facetID uint) (int64, error)

	ListFacetValues(facetID uint, includeInactive bool) ([]facetdomain.FacetValue, error)
	GetFacetValueByID(id uint) (*facetdomain.FacetValue, error)
	GetFacetValueBySlug(facetID uint, slug string) (*facetdomain.FacetValue, error)
	CreateFacetValue(item *facetdomain.FacetValue) error
	UpdateFacetValue(item *facetdomain.FacetValue) error
	DeleteFacetValue(id uint) error
}

// ProductValueRepository 是商品与筛选取值关联的持久化端口。
type ProductValueRepository interface {
	ListValueIDsByProduct(productID uint) ([]uint, error)
	ListValueIDsByProductIDs(productIDs []uint) (map[uint][]uint, error)
	ReplaceProductValues(productID uint, valueIDs []uint) error
	DeleteByProduct(productID uint) error
	CountProductsByValue(valueID uint) (int64, error)
}

// Selector 把原始维度选择解析为可执行的取值分组。
//
// ResolveValueGroups 返回的每个分组是一组取值 ID（组内 OR），多个分组之间是 AND。
// 无法解析出取值的维度会被忽略，不会让整个筛选失效。
type Selector interface {
	ParseSelection(raw string) Selection
	ResolveValueGroups(selection Selection) ([][]uint, error)
}
