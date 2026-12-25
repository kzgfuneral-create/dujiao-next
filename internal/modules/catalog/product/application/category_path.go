package productapplication

import (
	categorydomain "github.com/dujiao-next/internal/modules/catalog/category/domain"
	"github.com/dujiao-next/internal/shared/jsonmap"
)

// CategoryPathItem 是商品详情面包屑链上的一个类目节点。
type CategoryPathItem struct {
	ID   uint         `json:"id"`
	Slug string       `json:"slug"`
	Name jsonmap.JSON `json:"name"`
}

// ListFacetValueIDs 返回商品命中的筛选取值 ID 列表。
//
// 未挂取值时返回 nil（调用方据此省略响应字段）。
func (s *Service) ListFacetValueIDs(productID uint) ([]uint, error) {
	if s.facetValues == nil || productID == 0 {
		return nil, nil
	}
	return s.facetValues.ListValueIDsByProduct(productID)
}

// ResolveCategoryPath 计算从根类目到目标类目的面包屑链。
//
// 返回结果按根→当前排序。类目不存在时返回 nil。
// 父链断裂（父类目被删除）时只返回能解析到的部分，不报错 —— 详情页仍应正常展示。
func (s *Service) ResolveCategoryPath(categoryID uint) ([]CategoryPathItem, error) {
	if s.categories == nil || categoryID == 0 {
		return nil, nil
	}
	categories, err := s.categories.List()
	if err != nil {
		return nil, err
	}
	byID := make(map[uint]categorydomain.Category, len(categories))
	for _, category := range categories {
		byID[category.ID] = category
	}
	current, ok := byID[categoryID]
	if !ok {
		return nil, nil
	}

	// 从当前类目向上回溯，再反转成根→当前。
	chain := make([]CategoryPathItem, 0, 4)
	visited := make(map[uint]struct{}, 4)
	for {
		chain = append(chain, CategoryPathItem{
			ID:   current.ID,
			Slug: current.Slug,
			Name: current.NameJSON,
		})
		visited[current.ID] = struct{}{}
		if current.ParentID == 0 {
			break
		}
		parent, exists := byID[current.ParentID]
		if !exists {
			// 父链断裂：保留已解析到的部分。
			break
		}
		if _, loop := visited[parent.ID]; loop {
			// 数据异常形成环，停止回溯避免死循环。
			break
		}
		current = parent
	}
	for i, j := 0, len(chain)-1; i < j; i, j = i+1, j-1 {
		chain[i], chain[j] = chain[j], chain[i]
	}
	return chain, nil
}
