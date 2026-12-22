package facetapp

import (
	"strings"

	facetcontract "github.com/dujiao-next/internal/modules/catalog/product/facet/contract"
)

// ParseSelection 解析 `?facets=type:roaming,region:us` 形式的查询串。
//
// 规则（契约 §3.2）：
//   - 逗号分隔的条目形如 `维度slug:取值slug`
//   - 非法条目（不含 ":"、值为空、slug 为空）**忽略**，不报错
//   - 同一维度内多个取值是 OR，跨维度之间是 AND
func ParseSelection(raw string) facetcontract.Selection {
	selection := facetcontract.Selection{}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return selection
	}
	for _, chunk := range strings.Split(trimmed, ",") {
		item := strings.TrimSpace(chunk)
		if item == "" {
			continue
		}
		separator := strings.Index(item, ":")
		if separator <= 0 {
			continue
		}
		facetSlug := strings.TrimSpace(item[:separator])
		valueSlug := strings.TrimSpace(item[separator+1:])
		if facetSlug == "" || valueSlug == "" {
			continue
		}
		existing := selection[facetSlug]
		duplicated := false
		for _, candidate := range existing {
			if candidate == valueSlug {
				duplicated = true
				break
			}
		}
		if duplicated {
			continue
		}
		selection[facetSlug] = append(existing, valueSlug)
	}
	return selection
}

// ResolveValueGroups 把维度选择解析为取值 ID 分组。
//
// 返回的每个分组是一组取值 ID（组内 OR），多个分组之间是 AND。
// 无法解析出取值的维度会被整个忽略（等价于该维度不参与筛选），
// 避免一个拼错的 slug 让整个商品列表变空。
func (s *Service) ResolveValueGroups(selection facetcontract.Selection) ([][]uint, error) {
	if len(selection) == 0 {
		return nil, nil
	}
	groups := make([][]uint, 0, len(selection))
	for facetSlug, valueSlugs := range selection {
		if len(valueSlugs) == 0 {
			continue
		}
		facet, err := s.repository.GetFacetBySlug(facetSlug)
		if err != nil {
			return nil, err
		}
		if facet == nil {
			continue
		}
		valueIDs := make([]uint, 0, len(valueSlugs))
		for _, valueSlug := range valueSlugs {
			value, err := s.repository.GetFacetValueBySlug(facet.ID, valueSlug)
			if err != nil {
				return nil, err
			}
			if value == nil {
				continue
			}
			valueIDs = append(valueIDs, value.ID)
		}
		if len(valueIDs) == 0 {
			continue
		}
		groups = append(groups, valueIDs)
	}
	if len(groups) == 0 {
		return nil, nil
	}
	return groups, nil
}

// ResolveValueGroupsFromRaw 解析查询串并直接解析为取值 ID 分组。
func (s *Service) ResolveValueGroupsFromRaw(raw string) ([][]uint, error) {
	return s.ResolveValueGroups(ParseSelection(raw))
}
