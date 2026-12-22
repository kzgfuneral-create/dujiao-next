package facetapp

import (
	"fmt"
	"strconv"
	"strings"

	facetcontract "github.com/dujiao-next/internal/modules/catalog/product/facet/contract"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	"github.com/dujiao-next/internal/shared/jsonmap"
)

// FacetInput 是创建与更新筛选维度的应用层输入。
type FacetInput struct {
	Slug      string
	NameJSON  map[string]interface{}
	Icon      string
	SortOrder int
	IsActive  *bool
}

// FacetValueInput 是创建与更新筛选取值的应用层输入。
type FacetValueInput struct {
	FacetID   uint
	Slug      string
	NameJSON  map[string]interface{}
	SortOrder int
	IsActive  *bool
}

// FacetSummary 是维度及其取值的读模型。
type FacetSummary struct {
	Facet  facetdomain.Facet
	Values []FacetValueSummary
}

// FacetValueSummary 是取值及其商品计数的读模型。
type FacetValueSummary struct {
	Value        facetdomain.FacetValue
	ProductCount int64
}

// Service 承载筛选维度与取值的查询、写入和商品关联用例。
type Service struct {
	repository  facetcontract.Repository
	productVals facetcontract.ProductValueRepository
}

// NewService 创建筛选维度应用服务。
func NewService(repository facetcontract.Repository, productVals facetcontract.ProductValueRepository) *Service {
	return &Service{repository: repository, productVals: productVals}
}

// ListFacets 返回维度列表（includeInactive 为真时包含停用维度），并带上取值。
func (s *Service) ListFacets(includeInactive bool) ([]FacetSummary, error) {
	facets, err := s.repository.ListFacets(includeInactive)
	if err != nil {
		return nil, err
	}
	summaries := make([]FacetSummary, 0, len(facets))
	for index := range facets {
		facet := facets[index]
		values, err := s.repository.ListFacetValues(facet.ID, true)
		if err != nil {
			return nil, err
		}
		summaries = append(summaries, FacetSummary{
			Facet:  facet,
			Values: s.summarizeValues(values),
		})
	}
	return summaries, nil
}

// ListActiveFacets 返回启用维度及其启用取值，供公开筛选栏使用。
func (s *Service) ListActiveFacets() ([]FacetSummary, error) {
	facets, err := s.repository.ListFacets(false)
	if err != nil {
		return nil, err
	}
	summaries := make([]FacetSummary, 0, len(facets))
	for index := range facets {
		facet := facets[index]
		values, err := s.repository.ListFacetValues(facet.ID, false)
		if err != nil {
			return nil, err
		}
		summaries = append(summaries, FacetSummary{
			Facet:  facet,
			Values: s.summarizeValues(values),
		})
	}
	return summaries, nil
}

// ListValues 返回某维度下的取值列表。
func (s *Service) ListValues(facetID uint, includeInactive bool) ([]FacetValueSummary, error) {
	values, err := s.repository.ListFacetValues(facetID, includeInactive)
	if err != nil {
		return nil, err
	}
	return s.summarizeValues(values), nil
}

func (s *Service) summarizeValues(values []facetdomain.FacetValue) []FacetValueSummary {
	summaries := make([]FacetValueSummary, 0, len(values))
	for index := range values {
		value := values[index]
		count := int64(0)
		if s.productVals != nil {
			// 计数失败不阻断列表返回：徽标数字只是辅助信息。
			if counted, err := s.productVals.CountProductsByValue(value.ID); err == nil {
				count = counted
			}
		}
		summaries = append(summaries, FacetValueSummary{Value: value, ProductCount: count})
	}
	return summaries
}

// CreateFacet 创建筛选维度。
func (s *Service) CreateFacet(input FacetInput) (*facetdomain.Facet, error) {
	slug, err := normalizeSlug(input.Slug)
	if err != nil {
		return nil, err
	}
	existing, err := s.repository.GetFacetBySlug(slug)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, facetcontract.ErrSlugExists
	}
	isActive := true
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	facet := facetdomain.Facet{
		Slug:      slug,
		NameJSON:  normalizeNameJSON(input.NameJSON),
		Icon:      strings.TrimSpace(input.Icon),
		SortOrder: input.SortOrder,
		IsActive:  isActive,
	}
	if err := s.repository.CreateFacet(&facet); err != nil {
		return nil, err
	}
	return &facet, nil
}

// UpdateFacet 更新筛选维度。
func (s *Service) UpdateFacet(id uint, input FacetInput) (*facetdomain.Facet, error) {
	facet, err := s.repository.GetFacetByID(id)
	if err != nil {
		return nil, err
	}
	if facet == nil {
		return nil, facetcontract.ErrNotFound
	}
	slug, err := normalizeSlug(input.Slug)
	if err != nil {
		return nil, err
	}
	existing, err := s.repository.GetFacetBySlug(slug)
	if err != nil {
		return nil, err
	}
	if existing != nil && existing.ID != facet.ID {
		return nil, facetcontract.ErrSlugExists
	}
	facet.Slug = slug
	facet.NameJSON = normalizeNameJSON(input.NameJSON)
	facet.Icon = strings.TrimSpace(input.Icon)
	facet.SortOrder = input.SortOrder
	if input.IsActive != nil {
		facet.IsActive = *input.IsActive
	}
	if err := s.repository.UpdateFacet(facet); err != nil {
		return nil, err
	}
	return facet, nil
}

// SetFacetActive 启用或停用筛选维度。
func (s *Service) SetFacetActive(id uint, active bool) (*facetdomain.Facet, error) {
	facet, err := s.repository.GetFacetByID(id)
	if err != nil {
		return nil, err
	}
	if facet == nil {
		return nil, facetcontract.ErrNotFound
	}
	facet.IsActive = active
	if err := s.repository.UpdateFacet(facet); err != nil {
		return nil, err
	}
	return facet, nil
}

// DeleteFacet 软删筛选维度；维度下仍有取值时拒绝。
func (s *Service) DeleteFacet(id uint) error {
	facet, err := s.repository.GetFacetByID(id)
	if err != nil {
		return err
	}
	if facet == nil {
		return facetcontract.ErrNotFound
	}
	count, err := s.repository.CountFacetValues(facet.ID)
	if err != nil {
		return err
	}
	if count > 0 {
		return facetcontract.ErrInUse
	}
	return s.repository.DeleteFacet(facet.ID)
}

// CreateFacetValue 创建筛选取值。
func (s *Service) CreateFacetValue(input FacetValueInput) (*facetdomain.FacetValue, error) {
	if input.FacetID == 0 {
		return nil, facetcontract.ErrInvalid
	}
	slug, err := normalizeSlug(input.Slug)
	if err != nil {
		return nil, err
	}
	facet, err := s.repository.GetFacetByID(input.FacetID)
	if err != nil {
		return nil, err
	}
	if facet == nil {
		return nil, facetcontract.ErrNotFound
	}
	existing, err := s.repository.GetFacetValueBySlug(facet.ID, slug)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, facetcontract.ErrSlugExists
	}
	isActive := true
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	value := facetdomain.FacetValue{
		FacetID:   facet.ID,
		Slug:      slug,
		NameJSON:  normalizeNameJSON(input.NameJSON),
		SortOrder: input.SortOrder,
		IsActive:  isActive,
	}
	if err := s.repository.CreateFacetValue(&value); err != nil {
		return nil, err
	}
	return &value, nil
}

// UpdateFacetValue 更新筛选取值（允许换维度）。
func (s *Service) UpdateFacetValue(id uint, input FacetValueInput) (*facetdomain.FacetValue, error) {
	value, err := s.repository.GetFacetValueByID(id)
	if err != nil {
		return nil, err
	}
	if value == nil {
		return nil, facetcontract.ErrNotFound
	}
	targetFacetID := value.FacetID
	if input.FacetID != 0 {
		targetFacetID = input.FacetID
	}
	if targetFacetID == 0 {
		return nil, facetcontract.ErrInvalid
	}
	facet, err := s.repository.GetFacetByID(targetFacetID)
	if err != nil {
		return nil, err
	}
	if facet == nil {
		return nil, facetcontract.ErrNotFound
	}
	slug, err := normalizeSlug(input.Slug)
	if err != nil {
		return nil, err
	}
	existing, err := s.repository.GetFacetValueBySlug(facet.ID, slug)
	if err != nil {
		return nil, err
	}
	if existing != nil && existing.ID != value.ID {
		return nil, facetcontract.ErrSlugExists
	}
	value.FacetID = facet.ID
	value.Slug = slug
	value.NameJSON = normalizeNameJSON(input.NameJSON)
	value.SortOrder = input.SortOrder
	if input.IsActive != nil {
		value.IsActive = *input.IsActive
	}
	if err := s.repository.UpdateFacetValue(value); err != nil {
		return nil, err
	}
	return value, nil
}

// SetFacetValueActive 启用或停用筛选取值。
func (s *Service) SetFacetValueActive(id uint, active bool) (*facetdomain.FacetValue, error) {
	value, err := s.repository.GetFacetValueByID(id)
	if err != nil {
		return nil, err
	}
	if value == nil {
		return nil, facetcontract.ErrNotFound
	}
	value.IsActive = active
	if err := s.repository.UpdateFacetValue(value); err != nil {
		return nil, err
	}
	return value, nil
}

// DeleteFacetValue 软删筛选取值；取值仍挂在商品上时拒绝。
func (s *Service) DeleteFacetValue(id uint) error {
	value, err := s.repository.GetFacetValueByID(id)
	if err != nil {
		return err
	}
	if value == nil {
		return facetcontract.ErrNotFound
	}
	if s.productVals != nil {
		count, err := s.productVals.CountProductsByValue(value.ID)
		if err != nil {
			return err
		}
		if count > 0 {
			return facetcontract.ErrInUse
		}
	}
	return s.repository.DeleteFacetValue(value.ID)
}

// ListValueIDsByProductIDs 返回商品到筛选取值 ID 的映射。
func (s *Service) ListValueIDsByProductIDs(productIDs []uint) (map[uint][]uint, error) {
	if s.productVals == nil {
		return map[uint][]uint{}, nil
	}
	return s.productVals.ListValueIDsByProductIDs(productIDs)
}

// ListValueIDsByProduct 返回单个商品挂的筛选取值 ID。
func (s *Service) ListValueIDsByProduct(productID uint) ([]uint, error) {
	if s.productVals == nil {
		return nil, nil
	}
	return s.productVals.ListValueIDsByProduct(productID)
}

// ReplaceProductValues 全量替换商品挂的筛选取值（空列表表示清空）。
func (s *Service) ReplaceProductValues(productID uint, valueIDs []uint) error {
	if s.productVals == nil {
		return facetcontract.ErrInvalid
	}
	unique := make([]uint, 0, len(valueIDs))
	seen := make(map[uint]struct{}, len(valueIDs))
	for _, valueID := range valueIDs {
		if valueID == 0 {
			continue
		}
		if _, ok := seen[valueID]; ok {
			continue
		}
		seen[valueID] = struct{}{}
		unique = append(unique, valueID)
	}
	for _, valueID := range unique {
		value, err := s.repository.GetFacetValueByID(valueID)
		if err != nil {
			return err
		}
		if value == nil {
			return fmt.Errorf("%w: facet value %d does not exist", facetcontract.ErrValueNotFound, valueID)
		}
	}
	return s.productVals.ReplaceProductValues(productID, unique)
}

// DeleteProductValues 清理商品挂的全部筛选取值关联。
func (s *Service) DeleteProductValues(productID uint) error {
	if s.productVals == nil {
		return nil
	}
	return s.productVals.DeleteByProduct(productID)
}

// ValidateFacetValueIDs 校验筛选取值 ID 是否都存在，返回去重后的有效 ID 列表。
func (s *Service) ValidateFacetValueIDs(valueIDs []uint) ([]uint, error) {
	unique := make([]uint, 0, len(valueIDs))
	seen := make(map[uint]struct{}, len(valueIDs))
	for _, valueID := range valueIDs {
		if valueID == 0 {
			continue
		}
		if _, ok := seen[valueID]; ok {
			continue
		}
		seen[valueID] = struct{}{}
		unique = append(unique, valueID)
	}
	for _, valueID := range unique {
		value, err := s.repository.GetFacetValueByID(valueID)
		if err != nil {
			return nil, err
		}
		if value == nil {
			return nil, fmt.Errorf("%w: facet value %d does not exist", facetcontract.ErrValueNotFound, valueID)
		}
	}
	return unique, nil
}

func normalizeSlug(raw string) (string, error) {
	slug := strings.ToLower(strings.TrimSpace(raw))
	if slug == "" {
		return "", facetcontract.ErrInvalid
	}
	if len(slug) > 64 {
		return "", facetcontract.ErrInvalid
	}
	for _, r := range slug {
		switch {
		case r >= 'a' && r <= 'z':
		case r >= '0' && r <= '9':
		case r == '-' || r == '_':
		default:
			return "", facetcontract.ErrInvalid
		}
	}
	return slug, nil
}

func normalizeNameJSON(raw map[string]interface{}) jsonmap.JSON {
	if len(raw) == 0 {
		return jsonmap.JSON{}
	}
	return jsonmap.JSON(raw)
}

// ParseFacetID 解析路径参数中的维度 ID。
func ParseFacetID(raw string) (uint, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0, facetcontract.ErrInvalid
	}
	parsed, err := strconv.ParseUint(trimmed, 10, 64)
	if err != nil || parsed == 0 {
		return 0, facetcontract.ErrInvalid
	}
	return uint(parsed), nil
}
