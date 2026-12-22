package bepusdt

import "strings"

// BEpusdt 各交易类型的链上最小单位精度。
//
// 这些值与 BEpusdt 上游 app/conf/const.go 中的 Decimals 常量保持一致
// （上游用负数表示精度，这里用正数表示小数位数）。
//
// 精度必须精确：链上到账金额通常要求与订单金额**完全相等**，页面展示的十进制金额
// 与实际最小单位整数之间的换算一旦引入浮点误差（例如 0.07 * 1e18 得到
// 70000000000000008 而不是 70000000000000000），订单就永远不会匹配。
const (
	// BSC 上的 USDT/USDC 是 18 位精度（与 ERC20 的 6 位不同）。
	bepusdtDecimalsBSC = 18
	// Tron / 以太坊 / Polygon / XLayer / Plasma / Arbitrum / Aptos / Solana 上的稳定币为 6 位。
	bepusdtDecimalsStable = 6
	// TON 为 9 位。
	bepusdtDecimalsTON = 9
	// 原生币精度。
	bepusdtDecimalsTRX = 6
	bepusdtDecimalsETH = 18
	bepusdtDecimalsBNB = 18
)

// tradeTypeDecimals 记录已知的 trade_type 到链上精度的映射。
var tradeTypeDecimals = map[string]int{
	"usdt.bep20":    bepusdtDecimalsBSC,
	"usdc.bep20":    bepusdtDecimalsBSC,
	"usdt.trc20":    bepusdtDecimalsStable,
	"usdc.trc20":    bepusdtDecimalsStable,
	"usdt.erc20":    bepusdtDecimalsStable,
	"usdc.erc20":    bepusdtDecimalsStable,
	"usdt.polygon":  bepusdtDecimalsStable,
	"usdc.polygon":  bepusdtDecimalsStable,
	"usdt.xlayer":   bepusdtDecimalsStable,
	"usdc.xlayer":   bepusdtDecimalsStable,
	"usdt.plasma":   bepusdtDecimalsStable,
	"usdt.arbitrum": bepusdtDecimalsStable,
	"usdc.arbitrum": bepusdtDecimalsStable,
	"usdt.aptos":    bepusdtDecimalsStable,
	"usdc.aptos":    bepusdtDecimalsStable,
	"usdt.solana":   bepusdtDecimalsStable,
	"usdc.solana":   bepusdtDecimalsStable,
	"usdt.ton":      bepusdtDecimalsTON,
	"tron.trx":      bepusdtDecimalsTRX,
	"eth.eth":       bepusdtDecimalsETH,
	"bsc.bnb":       bepusdtDecimalsBNB,
}

// TradeTypeDecimals 返回指定 trade_type 的链上最小单位精度（小数位数）。
// 未知 trade_type 返回 0，表示无法确定精度，调用方应据此隐藏精确金额展示。
func TradeTypeDecimals(tradeType string) int {
	normalized := strings.ToLower(strings.TrimSpace(tradeType))
	if normalized == "" {
		return 0
	}
	if decimals, ok := tradeTypeDecimals[normalized]; ok {
		return decimals
	}
	return 0
}
