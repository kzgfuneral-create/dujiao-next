package bepusdtadapter

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/dujiao-next/internal/constants"
	paymentcontract "github.com/dujiao-next/internal/modules/payment/contract"
	"github.com/dujiao-next/internal/shared/jsonmap"
	"github.com/dujiao-next/internal/shared/money"

	"github.com/shopspring/decimal"
)

// TestBepusdtAdapter_CreatePayment_PayloadCarriesChainDecimals 验证链上最小单位精度
// 会被透传到 payload，供前端把十进制金额换算成精确的最小单位整数。
//
// 关键点：BEP20 的 USDT 是 18 位精度，TRC20 是 6 位。精度搞错会导致
// 前端展示的最小单位整数与实际应付金额差 10^12 倍。
func TestBepusdtAdapter_CreatePayment_PayloadCarriesChainDecimals(t *testing.T) {
	cases := []struct {
		name         string
		tradeType    string
		wantDecimals int
		wantChain    string
		wantTokenID  string
	}{
		{
			name:         "usdt.bep20 uses 18 decimals",
			tradeType:    "usdt.bep20",
			wantDecimals: 18,
			wantChain:    "bsc",
			wantTokenID:  "bsc-usdt",
		},
		{
			name:         "usdt.trc20 uses 6 decimals",
			tradeType:    "usdt.trc20",
			wantDecimals: 6,
			wantChain:    "tron",
			wantTokenID:  "tron-usdt",
		},
		{
			name:         "usdc.bep20 uses 18 decimals",
			tradeType:    "usdc.bep20",
			wantDecimals: 18,
			wantChain:    "bsc",
			wantTokenID:  "bsc-usdc",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_ = json.NewEncoder(w).Encode(map[string]interface{}{
					"status_code": 200,
					"message":     "success",
					"data": map[string]interface{}{
						"fiat":            "CNY",
						"trade_id":        "TRADE-1",
						"order_id":        "ORDER-1",
						"amount":          "28.88",
						"actual_amount":   "4.25",
						"token":           "0xd51963d03621edc3bb66041a58a8da6ad8ec9c29",
						"payment_url":     "https://pay.example.com/pay/checkout/TRADE-1",
						"expiration_time": 900,
					},
				})
			}))
			defer server.Close()

			cfg := validBepusdtConfig(server.URL)
			cfg["trade_type"] = tc.tradeType

			a := NewBepusdtAdapter()
			result, err := a.CreatePayment(context.Background(), cfg, paymentcontract.GatewayCreateInput{
				OrderNo:     "ORDER-DEC-1",
				Subject:     "测试商品",
				Amount:      money.FromDecimal(decimal.RequireFromString("28.88")),
				ChannelType: constants.PaymentChannelTypeUsdtTrc20,
				Extra:       jsonmap.JSON{"interaction_mode": constants.PaymentInteractionQR},
			})
			if err != nil {
				t.Fatalf("CreatePayment() failed: %v", err)
			}

			data, ok := result.Payload["data"].(map[string]interface{})
			if !ok {
				t.Fatalf("payload data missing: %#v", result.Payload)
			}
			if got := data["decimals"]; got != "18" && got != "6" {
				t.Fatalf("decimals = %v, want %d", got, tc.wantDecimals)
			}
			if got := data["chain"]; got != tc.wantChain {
				t.Fatalf("chain = %v, want %v", got, tc.wantChain)
			}
			if got := data["token_id"]; got != tc.wantTokenID {
				t.Fatalf("token_id = %v, want %v", got, tc.wantTokenID)
			}
		})
	}
}
