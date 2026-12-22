package migrations

import (
	"errors"
	"fmt"
	"strings"
	"time"

	facetdomain "github.com/dujiao-next/internal/modules/catalog/product/facet/domain"
	settingsstore "github.com/dujiao-next/internal/modules/settings/infrastructure/gormstore"
	"github.com/dujiao-next/internal/platform/database/gormdb"
	"github.com/dujiao-next/internal/shared/jsonmap"
	"gorm.io/gorm"
)

// seedNameJSON 把种子定义的多语言名称转成可持久化的 JSON 对象。
func seedNameJSON(name map[string]string) jsonmap.JSON {
	result := jsonmap.JSON{}
	for key, value := range name {
		result[key] = value
	}
	return result
}

const facetSeedMigrationSettingKey = "migration/catalog_facet_seed_v1"

// facetSeedDimension 是预置筛选维度的种子定义。
type facetSeedDimension struct {
	Slug string
	// Name 是多语言名称。
	Name map[string]string
	// Values 是该维度下的预置取值。
	Values []facetSeedValue
}

// facetSeedValue 是预置筛选取值的种子定义。
type facetSeedValue struct {
	Slug string
	Name map[string]string
}

// facetSeedDimensions 是契约 §2.5 约定的预置维度与取值。
//
// 只建维度与取值，不把任何商品挂到取值上（挂哪个由站长在后台选）。
var facetSeedDimensions = []facetSeedDimension{
	{
		Slug: "type",
		Name: map[string]string{"zh-CN": "类型", "zh-TW": "類型", "en-US": "Type"},
		Values: []facetSeedValue{
			{Slug: "roaming", Name: map[string]string{"zh-CN": "漫游上网", "zh-TW": "漫遊上網", "en-US": "Roaming"}},
			{Slug: "number", Name: map[string]string{"zh-CN": "注册保号", "zh-TW": "註冊保號", "en-US": "Number Registration"}},
			{Slug: "dedicated", Name: map[string]string{"zh-CN": "专线网络", "zh-TW": "專線網路", "en-US": "Dedicated Network"}},
			{Slug: "membership", Name: map[string]string{"zh-CN": "账号会员", "zh-TW": "帳號會員", "en-US": "Membership"}},
			{Slug: "ucard", Name: map[string]string{"zh-CN": "U卡", "zh-TW": "U卡", "en-US": "U Card"}},
			{Slug: "other", Name: map[string]string{"zh-CN": "其他", "zh-TW": "其他", "en-US": "Other"}},
		},
	},
	{
		Slug: "region",
		Name: map[string]string{"zh-CN": "地区", "zh-TW": "地區", "en-US": "Region"},
		Values: []facetSeedValue{
			{Slug: "us", Name: map[string]string{"zh-CN": "美国", "zh-TW": "美國", "en-US": "United States"}},
			{Slug: "sea", Name: map[string]string{"zh-CN": "东南亚", "zh-TW": "東南亞", "en-US": "Southeast Asia"}},
			{Slug: "hk", Name: map[string]string{"zh-CN": "香港", "zh-TW": "香港", "en-US": "Hong Kong"}},
			{Slug: "jp", Name: map[string]string{"zh-CN": "日本", "zh-TW": "日本", "en-US": "Japan"}},
			{Slug: "uk", Name: map[string]string{"zh-CN": "英国", "zh-TW": "英國", "en-US": "United Kingdom"}},
			{Slug: "ng", Name: map[string]string{"zh-CN": "尼日利亚", "zh-TW": "奈及利亞", "en-US": "Nigeria"}},
			{Slug: "nz", Name: map[string]string{"zh-CN": "新西兰", "zh-TW": "紐西蘭", "en-US": "New Zealand"}},
			{Slug: "au", Name: map[string]string{"zh-CN": "澳大利亚", "zh-TW": "澳大利亞", "en-US": "Australia"}},
		},
	},
}

// ensureFacetSeedMigration 幂等地建立预置筛选维度与取值。
//
// 幂等性由 settings 表的迁移标记保证：标记 done 时直接跳过；
// 即使标记缺失，插入逻辑本身也按 slug 做「存在即跳过」，重复启动不会产生重复行。
func ensureFacetSeedMigration() error {
	if gormdb.DB == nil {
		return errors.New("database is not initialized")
	}

	var marker settingsstore.SettingRecord
	if err := gormdb.DB.First(&marker, "key = ?", facetSeedMigrationSettingKey).Error; err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
	} else if migrationDone(marker.ValueJSON) {
		return nil
	}

	return gormdb.DB.Transaction(func(tx *gorm.DB) error {
		for _, dimension := range facetSeedDimensions {
			facet, err := ensureSeedFacet(tx, dimension)
			if err != nil {
				return err
			}
			for _, value := range dimension.Values {
				if err := ensureSeedFacetValue(tx, facet.ID, value); err != nil {
					return err
				}
			}
		}

		marker := settingsstore.SettingRecord{
			Key: facetSeedMigrationSettingKey,
			ValueJSON: jsonmap.JSON{
				"done":        true,
				"migrated_at": time.Now().UTC().Format(time.RFC3339),
			},
		}
		return tx.Save(&marker).Error
	})
}

// ensureSeedFacet 按 slug 建立维度；已存在（含软删残留）时复用同一条记录。
func ensureSeedFacet(tx *gorm.DB, dimension facetSeedDimension) (*facetdomain.Facet, error) {
	var existing facetdomain.Facet
	err := tx.Unscoped().Where("slug = ?", dimension.Slug).First(&existing).Error
	if err == nil {
		// 软删残留：恢复并补齐名称，保证 slug 唯一索引不被占用。
		if existing.DeletedAt != nil {
			if err := tx.Unscoped().Model(&facetdomain.Facet{}).
				Where("id = ?", existing.ID).
				Updates(map[string]interface{}{
					"deleted_at": nil,
					"name_json":  seedNameJSON(dimension.Name),
					"is_active":  true,
				}).Error; err != nil {
				return nil, err
			}
		}
		return &existing, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}

	facet := facetdomain.Facet{
		Slug:     dimension.Slug,
		NameJSON: seedNameJSON(dimension.Name),
		IsActive: true,
	}
	if err := tx.Create(&facet).Error; err != nil {
		return nil, err
	}
	return &facet, nil
}

// ensureSeedFacetValue 按维度与 slug 建立取值；已存在（含软删残留）时复用同一条记录。
func ensureSeedFacetValue(tx *gorm.DB, facetID uint, value facetSeedValue) error {
	var existing facetdomain.FacetValue
	err := tx.Unscoped().Where("facet_id = ? AND slug = ?", facetID, value.Slug).First(&existing).Error
	if err == nil {
		if existing.DeletedAt != nil {
			if err := tx.Unscoped().Model(&facetdomain.FacetValue{}).
				Where("id = ?", existing.ID).
				Updates(map[string]interface{}{
					"deleted_at": nil,
					"name_json":  seedNameJSON(value.Name),
					"is_active":  true,
				}).Error; err != nil {
				return err
			}
		}
		return nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}

	row := facetdomain.FacetValue{
		FacetID:  facetID,
		Slug:     value.Slug,
		NameJSON: seedNameJSON(value.Name),
		IsActive: true,
	}
	if err := tx.Create(&row).Error; err != nil {
		return err
	}
	return nil
}

// facetSeedSummary 汇总种子结果，供迁移测试断言幂等性。
func facetSeedSummary(tx *gorm.DB) (string, error) {
	var facets []facetdomain.Facet
	if err := tx.Unscoped().Order("slug ASC").Find(&facets).Error; err != nil {
		return "", err
	}
	parts := make([]string, 0, len(facets))
	for _, facet := range facets {
		var values []facetdomain.FacetValue
		if err := tx.Unscoped().Where("facet_id = ?", facet.ID).Order("slug ASC").Find(&values).Error; err != nil {
			return "", err
		}
		slugs := make([]string, 0, len(values))
		for _, value := range values {
			slugs = append(slugs, value.Slug)
		}
		parts = append(parts, fmt.Sprintf("%s:[%s]", facet.Slug, strings.Join(slugs, ",")))
	}
	return strings.Join(parts, "|"), nil
}
