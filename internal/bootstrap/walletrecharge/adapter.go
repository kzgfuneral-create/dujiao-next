// Package walletrecharge 组装分销代理资格判定。
//
// 平台规则：除分销代理外，普通用户与游客不支持余额自助充值，也不支持用余额支付订单。
// 两项能力共用同一资格来源，资格端口未装配或查询失败时一律按拒绝处理。
//
// 分销代理的判定依据只有一条：分销商资料审核通过（reseller_profiles.status=active），
// 即已建分销子站、拿分销利润、用余额进货的那类账号。
//
// API 对接凭证只是分销商在子站对接主站进货的鉴权手段，不单独构成钱包资格：
// 凭证审批与分销资料审核是两条独立流程，光有凭证不代表已建分销子站。
//
// 判定放在 bootstrap 层完成，避免 reseller 模块直接依赖其它模块。
package walletrecharge

import (
	resellercontract "github.com/dujiao-next/internal/modules/reseller/contract"
)

// Eligibility 实现支付与钱包模块的 WalletEligibility 端口。
type Eligibility struct {
	resellers resellercontract.WalletEligibility
}

// New 组装分销代理资格判定：分销商资料审核通过即视为分销代理。
func New(resellers resellercontract.WalletEligibility) *Eligibility {
	return &Eligibility{resellers: resellers}
}

// IsWalletEligible 判断用户是否具备分销代理资格（余额充值与余额支付共用同一资格）。
// 子判定出错即返回错误，避免把故障误判成"有资格"而放行充值或余额扣款。
func (e *Eligibility) IsWalletEligible(userID uint) (bool, error) {
	if e == nil || userID == 0 {
		return false, nil
	}
	if e.resellers == nil {
		return false, nil
	}
	return e.resellers.IsWalletEligible(userID)
}
