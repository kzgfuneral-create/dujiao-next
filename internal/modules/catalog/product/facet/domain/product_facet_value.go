package facetdomain

import "time"

// ProductReference 是 products 表的最小引用，仅用于声明 product_facet_values 的外键约束。
//
// 商品上下文拥有 products 表，本上下文不复制商品模型，只在迁移期借用一个最小结构，
// 让 GORM 生成的建表语句带上指向 products.id 的 ON DELETE CASCADE 外键。
type ProductReference struct {
	ID uint `gorm:"primarykey"`
}

// TableName 指定被引用的商品表
func (ProductReference) TableName() string {
	return "products"
}

// ProductFacetValue 商品与筛选取值的多对多关联表。
//
// 唯一索引 (product_id, facet_value_id) 保证同一商品不会重复挂同一个取值；
// 外键在物理删除时级联清理（商品是软删除，物理行还在，级联只在物理删除时生效）。
type ProductFacetValue struct {
	ID           uint              `gorm:"primarykey" json:"id"`                                                                                                        // 主键
	ProductID    uint              `gorm:"not null;index;uniqueIndex:idx_product_facet_values_pair" json:"product_id"`                                                  // 商品ID
	FacetValueID uint              `gorm:"not null;index;uniqueIndex:idx_product_facet_values_pair" json:"facet_value_id"`                                              // 取值ID
	CreatedAt    time.Time         `json:"created_at"`                                                                                                                  // 创建时间
	Product      *ProductReference `gorm:"foreignKey:ProductID;references:ID;constraint:fk_product_facet_values_product,OnUpdate:NO ACTION,OnDelete:CASCADE" json:"-"`  // 商品引用
	FacetValue   *FacetValue       `gorm:"foreignKey:FacetValueID;references:ID;constraint:fk_product_facet_values_value,OnUpdate:NO ACTION,OnDelete:CASCADE" json:"-"` // 取值引用
}

// TableName 指定表名
func (ProductFacetValue) TableName() string {
	return "product_facet_values"
}
