package bepusdt

import (
	"encoding/json"
	"testing"
)

// TestVerifyCallback_MatchesGatewaySignatureForHighPrecisionAmount 验证验签输入与
// 网关签名输入一致。
//
// BEpusdt 签名时用的是回调结构体里的原始字段（EpNotify.Amount 是 float64，
// EpNotify.ActualAmount 是 string）。如果验签方把 actual_amount 转成 float64，
// 当链上金额带有超出 float64 最短表示的小数位时（BEP20 常见 18 位），
// 签名串会与网关签的不一致，合法回调会被判为签名无效。
func TestVerifyCallback_MatchesGatewaySignatureForHighPrecisionAmount(t *testing.T) {
	const authToken = "token-001"

	cases := []struct {
		name         string
		body         string
		actualAmount string
	}{
		{
			name:         "18 decimals",
			body:         `{"trade_id":"T1","order_id":"O1","amount":0.5,"actual_amount":"0.190103844175917992","token":"0xabc","block_transaction_id":"0xdef","status":2}`,
			actualAmount: "0.190103844175917992",
		},
		{
			name:         "simple amount",
			body:         `{"trade_id":"T2","order_id":"O2","amount":0.5,"actual_amount":"0.07","token":"0xabc","block_transaction_id":"0xdef","status":2}`,
			actualAmount: "0.07",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			// 按 BEpusdt 的方式计算签名：字段取自回调结构体，
			// actual_amount 保持 string，amount 保持 float64。
			var probe map[string]interface{}
			if err := json.Unmarshal([]byte(tc.body), &probe); err != nil {
				t.Fatalf("unmarshal body: %v", err)
			}
			delete(probe, "signature")
			expected := Sign(probe, authToken)

			signed := tc.body[:len(tc.body)-1] + `,"signature":"` + expected + `"}`
			data, err := ParseCallback([]byte(signed))
			if err != nil {
				t.Fatalf("ParseCallback() failed: %v", err)
			}

			cfg := &Config{AuthToken: authToken}
			if err := VerifyCallback(cfg, data); err != nil {
				t.Fatalf("VerifyCallback() failed: %v", err)
			}
		})
	}
}

// TestVerifyCallback_RejectsTamperedSignature 确认篡改签名仍会被拒绝。
func TestVerifyCallback_RejectsTamperedSignature(t *testing.T) {
	body := `{"trade_id":"T1","order_id":"O1","amount":0.5,"actual_amount":"0.190103844175917992","token":"0xabc","block_transaction_id":"0xdef","status":2,"signature":"deadbeef"}`
	data, err := ParseCallback([]byte(body))
	if err != nil {
		t.Fatalf("ParseCallback() failed: %v", err)
	}
	if err := VerifyCallback(&Config{AuthToken: "token-001"}, data); err == nil {
		t.Fatal("VerifyCallback() should reject a tampered signature")
	}
}

// TestVerifyCallback_RejectsNonSuccessStatus 确认非成功状态被拒绝。
func TestVerifyCallback_RejectsNonSuccessStatus(t *testing.T) {
	body := `{"trade_id":"T1","order_id":"O1","amount":0.5,"actual_amount":"0.07","token":"0xabc","block_transaction_id":"0xdef","status":3,"signature":"x"}`
	data, err := ParseCallback([]byte(body))
	if err != nil {
		t.Fatalf("ParseCallback() failed: %v", err)
	}
	if err := VerifyCallback(&Config{AuthToken: "token-001"}, data); err == nil {
		t.Fatal("VerifyCallback() should reject a non-success status")
	}
}
