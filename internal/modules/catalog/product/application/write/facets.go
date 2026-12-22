package productwrite

import (
	"github.com/dujiao-next/internal/shared/jsonmap"
)

// replaceFacetValues 全量替换商品挂的筛选取值。
//
// 取值 ID 会在写入前校验（不存在的取值直接报错），避免关联表里出现悬空行。
func (s *WriteService) replaceFacetValues(repository ProductFacetValueRepository, productID uint, valueIDs []uint) error {
	if repository == nil {
		return nil
	}
	validated, err := repository.ValidateFacetValueIDs(valueIDs)
	if err != nil {
		return err
	}
	return repository.ReplaceProductValues(productID, validated)
}

// normalizeProductInfo 把请求携带的商品信息（多语言对象）归一化为可存储的 JSON。
//
// 语义：未携带 product_info 字段时保持原值（由调用方通过 ProductInfoSet 判断），
// 与 AffiliateRatePercent 的「显式携带才覆盖」口径一致。
func normalizeProductInfo(set bool, value map[string]interface{}) (jsonmap.JSON, bool) {
	if !set {
		return nil, false
	}
	if value == nil {
		return jsonmap.JSON{}, true
	}
	return jsonmap.JSON(value), true
}
