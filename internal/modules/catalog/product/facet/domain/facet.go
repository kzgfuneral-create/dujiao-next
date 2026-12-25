package facetdomain

import (
	"time"

	"github.com/dujiao-next/internal/shared/jsonmap"
)

// Facet 筛选维度表：如「类型」「地区」。
//
// 维度只描述「按什么维度筛」，具体可选取值由 FacetValue 承载。
type Facet struct {
	ID        uint         `gorm:"primarykey" json:"id"`                              // 主键
	Slug      string       `gorm:"type:varchar(64);uniqueIndex;not null" json:"slug"` // 维度标识，如 type / region
	NameJSON  jsonmap.JSON `gorm:"type:json;not null" json:"name"`                    // 多语言名称
	Icon      string       `gorm:"type:varchar(500)" json:"icon"`                     // 图标（图片路径，可空）
	SortOrder int          `gorm:"default:0;index" json:"sort_order"`                 // 排序权重
	IsActive  bool         `gorm:"not null;default:true;index" json:"is_active"`      // 停用后前台不展示
	CreatedAt time.Time    `gorm:"index" json:"created_at"`                           // 创建时间
	UpdatedAt time.Time    `json:"updated_at"`                                        // 更新时间
	DeletedAt *time.Time   `gorm:"index" json:"-"`                                    // 软删除时间
}

// TableName 指定表名
func (Facet) TableName() string {
	return "facets"
}

// FacetValue 维度下的取值表：如「漫游上网」「美国」。
//
// 唯一索引 (facet_id, slug) 保证同一维度下取值 slug 不重复；软删残留会在重建前被清理。
type FacetValue struct {
	ID        uint         `gorm:"primarykey" json:"id"`                                                          // 主键
	FacetID   uint         `gorm:"not null;index;uniqueIndex:idx_facet_values_facet_slug" json:"facet_id"`        // 所属维度ID
	Slug      string       `gorm:"type:varchar(64);not null;uniqueIndex:idx_facet_values_facet_slug" json:"slug"` // 取值标识
	NameJSON  jsonmap.JSON `gorm:"type:json;not null" json:"name"`                                                // 多语言名称
	SortOrder int          `gorm:"default:0;index" json:"sort_order"`                                             // 排序权重
	IsActive  bool         `gorm:"not null;default:true;index" json:"is_active"`                                  // 停用后前台不展示
	CreatedAt time.Time    `gorm:"index" json:"created_at"`                                                       // 创建时间
	UpdatedAt time.Time    `json:"updated_at"`                                                                    // 更新时间
	DeletedAt *time.Time   `gorm:"index" json:"-"`                                                                // 软删除时间
}

// TableName 指定表名
func (FacetValue) TableName() string {
	return "facet_values"
}
