package gormstore

import (
	"errors"
	"fmt"
	"time"

	facetcontract "github.com/dujiao-next/internal/modules/catalog/product/facet/contract"
	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"

	"gorm.io/gorm"
)

// nowUTC 返回当前 UTC 时间，用于软删除标记。
func nowUTC() time.Time {
	return time.Now().UTC()
}

// Store 是筛选维度与取值端口的 GORM 实现。
type Store struct {
	db *gorm.DB
}

var _ facetcontract.Repository = (*Store)(nil)
var _ facetcontract.ProductValueRepository = (*Store)(nil)

// New 创建筛选维度存储。
func New(db *gorm.DB) *Store {
	return &Store{db: db}
}

// WithTx 返回绑定到调用方事务的存储副本。
func (s *Store) WithTx(tx *gorm.DB) *Store {
	if tx == nil {
		return s
	}
	return &Store{db: tx}
}

// ====================  维度  ====================

// ListFacets 返回维度列表；includeInactive 为真时包含停用维度。
func (s *Store) ListFacets(includeInactive bool) ([]facetdomain.Facet, error) {
	var facets []facetdomain.Facet
	query := s.db.Model(&facetdomain.Facet{}).Where("deleted_at IS NULL")
	if !includeInactive {
		query = query.Where("is_active = ?", true)
	}
	if err := query.Order("sort_order DESC, id ASC").Find(&facets).Error; err != nil {
		return nil, err
	}
	return facets, nil
}

// GetFacetByID 按主键读取维度。
func (s *Store) GetFacetByID(id uint) (*facetdomain.Facet, error) {
	return s.getFacet(func(query *gorm.DB) *gorm.DB {
		return query.Where("id = ?", id)
	})
}

// GetFacetBySlug 按 slug 读取维度。
func (s *Store) GetFacetBySlug(slug string) (*facetdomain.Facet, error) {
	return s.getFacet(func(query *gorm.DB) *gorm.DB {
		return query.Where("slug = ?", slug)
	})
}

func (s *Store) getFacet(apply func(*gorm.DB) *gorm.DB) (*facetdomain.Facet, error) {
	var facet facetdomain.Facet
	query := apply(s.db.Model(&facetdomain.Facet{}).Where("deleted_at IS NULL"))
	if err := query.First(&facet).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &facet, nil
}

// CreateFacet 新建维度。
func (s *Store) CreateFacet(item *facetdomain.Facet) error {
	if err := s.purgeSoftDeletedFacetSlug(item.Slug); err != nil {
		return err
	}
	return s.db.Create(item).Error
}

// UpdateFacet 更新维度。
func (s *Store) UpdateFacet(item *facetdomain.Facet) error {
	if err := s.purgeSoftDeletedFacetSlug(item.Slug); err != nil {
		return err
	}
	return s.db.Model(&facetdomain.Facet{}).
		Where("id = ? AND deleted_at IS NULL", item.ID).
		Updates(map[string]interface{}{
			"slug":       item.Slug,
			"name_json":  item.NameJSON,
			"icon":       item.Icon,
			"sort_order": item.SortOrder,
			"is_active":  item.IsActive,
		}).Error
}

// DeleteFacet 软删维度。
func (s *Store) DeleteFacet(id uint) error {
	return s.db.Model(&facetdomain.Facet{}).
		Where("id = ? AND deleted_at IS NULL", id).
		Update("deleted_at", nowUTC()).Error
}

// CountFacetValues 统计某维度下未软删的取值数。
func (s *Store) CountFacetValues(facetID uint) (int64, error) {
	var count int64
	if err := s.db.Model(&facetdomain.FacetValue{}).
		Where("facet_id = ? AND deleted_at IS NULL", facetID).
		Count(&count).Error; err != nil {
		return 0, err
	}
	return count, nil
}

// purgeSoftDeletedFacetSlug 清理同 slug 的软删残留，保证唯一索引不会挡住重建。
func (s *Store) purgeSoftDeletedFacetSlug(slug string) error {
	var stale []facetdomain.Facet
	if err := s.db.Unscoped().
		Where("slug = ? AND deleted_at IS NOT NULL", slug).
		Find(&stale).Error; err != nil {
		return err
	}
	if len(stale) == 0 {
		return nil
	}
	ids := make([]uint, 0, len(stale))
	for index := range stale {
		ids = append(ids, stale[index].ID)
	}
	return s.db.Unscoped().Where("facet_id IN ?", ids).Delete(&facetdomain.FacetValue{}).Error
}

// ====================  取值  ====================

// ListFacetValues 返回某维度下的取值列表。
func (s *Store) ListFacetValues(facetID uint, includeInactive bool) ([]facetdomain.FacetValue, error) {
	var values []facetdomain.FacetValue
	query := s.db.Model(&facetdomain.FacetValue{}).Where("deleted_at IS NULL AND facet_id = ?", facetID)
	if !includeInactive {
		query = query.Where("is_active = ?", true)
	}
	if err := query.Order("sort_order DESC, id ASC").Find(&values).Error; err != nil {
		return nil, err
	}
	return values, nil
}

// GetFacetValueByID 按主键读取取值。
func (s *Store) GetFacetValueByID(id uint) (*facetdomain.FacetValue, error) {
	return s.getFacetValue(func(query *gorm.DB) *gorm.DB {
		return query.Where("id = ?", id)
	})
}

// GetFacetValueBySlug 按维度与 slug 读取取值。
func (s *Store) GetFacetValueBySlug(facetID uint, slug string) (*facetdomain.FacetValue, error) {
	return s.getFacetValue(func(query *gorm.DB) *gorm.DB {
		return query.Where("facet_id = ? AND slug = ?", facetID, slug)
	})
}

func (s *Store) getFacetValue(apply func(*gorm.DB) *gorm.DB) (*facetdomain.FacetValue, error) {
	var value facetdomain.FacetValue
	query := apply(s.db.Model(&facetdomain.FacetValue{}).Where("deleted_at IS NULL"))
	if err := query.First(&value).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &value, nil
}

// CreateFacetValue 新建取值。
func (s *Store) CreateFacetValue(item *facetdomain.FacetValue) error {
	if err := s.purgeSoftDeletedFacetValueSlug(item.FacetID, item.Slug); err != nil {
		return err
	}
	return s.db.Create(item).Error
}

// UpdateFacetValue 更新取值。
func (s *Store) UpdateFacetValue(item *facetdomain.FacetValue) error {
	if err := s.purgeSoftDeletedFacetValueSlug(item.FacetID, item.Slug); err != nil {
		return err
	}
	return s.db.Model(&facetdomain.FacetValue{}).
		Where("id = ? AND deleted_at IS NULL", item.ID).
		Updates(map[string]interface{}{
			"facet_id":   item.FacetID,
			"slug":       item.Slug,
			"name_json":  item.NameJSON,
			"sort_order": item.SortOrder,
			"is_active":  item.IsActive,
		}).Error
}

// DeleteFacetValue 软删取值。
func (s *Store) DeleteFacetValue(id uint) error {
	return s.db.Model(&facetdomain.FacetValue{}).
		Where("id = ? AND deleted_at IS NULL", id).
		Update("deleted_at", nowUTC()).Error
}

// purgeSoftDeletedFacetValueSlug 清理同维度同 slug 的软删残留及其商品关联。
func (s *Store) purgeSoftDeletedFacetValueSlug(facetID uint, slug string) error {
	var stale []facetdomain.FacetValue
	if err := s.db.Unscoped().
		Where("facet_id = ? AND slug = ? AND deleted_at IS NOT NULL", facetID, slug).
		Find(&stale).Error; err != nil {
		return err
	}
	if len(stale) == 0 {
		return nil
	}
	ids := make([]uint, 0, len(stale))
	for index := range stale {
		ids = append(ids, stale[index].ID)
	}
	if err := s.db.Unscoped().Where("facet_value_id IN ?", ids).Delete(&facetdomain.ProductFacetValue{}).Error; err != nil {
		return err
	}
	return s.db.Unscoped().Where("id IN ?", ids).Delete(&facetdomain.FacetValue{}).Error
}

// ====================  商品关联  ====================

// ListValueIDsByProduct 返回商品挂的筛选取值 ID。
func (s *Store) ListValueIDsByProduct(productID uint) ([]uint, error) {
	var rows []facetdomain.ProductFacetValue
	if err := s.db.Model(&facetdomain.ProductFacetValue{}).
		Where("product_id = ?", productID).
		Order("id ASC").
		Find(&rows).Error; err != nil {
		return nil, err
	}
	ids := make([]uint, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.FacetValueID)
	}
	return ids, nil
}

// ListValueIDsByProductIDs 批量返回商品到取值 ID 的映射。
func (s *Store) ListValueIDsByProductIDs(productIDs []uint) (map[uint][]uint, error) {
	result := make(map[uint][]uint, len(productIDs))
	if len(productIDs) == 0 {
		return result, nil
	}
	var rows []facetdomain.ProductFacetValue
	if err := s.db.Model(&facetdomain.ProductFacetValue{}).
		Where("product_id IN ?", productIDs).
		Order("product_id ASC, id ASC").
		Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		result[row.ProductID] = append(result[row.ProductID], row.FacetValueID)
	}
	return result, nil
}

// ValidateFacetValueIDs 校验筛选取值 ID 是否都存在，返回去重后的有效 ID 列表。
//
// 写入侧（商品创建/更新）用它挡住悬空关联：ID 不存在直接报错，不写库。
func (s *Store) ValidateFacetValueIDs(valueIDs []uint) ([]uint, error) {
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
		var count int64
		if err := s.db.Model(&facetdomain.FacetValue{}).
			Where("id = ? AND deleted_at IS NULL", valueID).
			Count(&count).Error; err != nil {
			return nil, err
		}
		if count == 0 {
			return nil, fmt.Errorf("%w: facet value %d does not exist", facetcontract.ErrValueNotFound, valueID)
		}
	}
	return unique, nil
}

// ReplaceProductValues 全量替换商品挂的筛选取值（空列表表示清空）。
func (s *Store) ReplaceProductValues(productID uint, valueIDs []uint) error {
	return s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("product_id = ?", productID).Delete(&facetdomain.ProductFacetValue{}).Error; err != nil {
			return err
		}
		if len(valueIDs) == 0 {
			return nil
		}
		rows := make([]facetdomain.ProductFacetValue, 0, len(valueIDs))
		for _, valueID := range valueIDs {
			rows = append(rows, facetdomain.ProductFacetValue{
				ProductID:    productID,
				FacetValueID: valueID,
			})
		}
		return tx.Create(&rows).Error
	})
}

// DeleteByProduct 清理商品挂的全部筛选取值关联。
func (s *Store) DeleteByProduct(productID uint) error {
	return s.db.Where("product_id = ?", productID).Delete(&facetdomain.ProductFacetValue{}).Error
}

// CountProductsByValue 统计取值下已上架且未软删的商品数。
func (s *Store) CountProductsByValue(valueID uint) (int64, error) {
	var count int64
	err := s.db.Model(&facetdomain.ProductFacetValue{}).
		Joins("JOIN products ON products.id = product_facet_values.product_id").
		Where("product_facet_values.facet_value_id = ?", valueID).
		Where("products.deleted_at IS NULL AND products.is_active = ?", true).
		Distinct("products.id").
		Count(&count).Error
	if err != nil {
		return 0, err
	}
	return count, nil
}
