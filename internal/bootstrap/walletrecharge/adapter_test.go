package walletrecharge

import (
	"errors"
	"testing"
)

type stubResellerEligibility struct {
	eligible bool
	err      error
	calls    int
}

func (s *stubResellerEligibility) IsWalletEligible(userID uint) (bool, error) {
	s.calls++
	if s.err != nil {
		return false, s.err
	}
	return s.eligible, nil
}

// TestEligibilityFollowsResellerProfileOnly 锁定平台规则：
// 余额资格只看分销商资料审核状态，API 对接凭证不单独构成资格。
func TestEligibilityFollowsResellerProfileOnly(t *testing.T) {
	stub := &stubResellerEligibility{eligible: true}
	eligibility := New(stub)

	got, err := eligibility.IsWalletEligible(7)
	if err != nil {
		t.Fatalf("IsWalletEligible returned error: %v", err)
	}
	if !got {
		t.Fatalf("approved reseller should be eligible")
	}
	if stub.calls != 1 {
		t.Fatalf("reseller eligibility lookups = %d, want 1", stub.calls)
	}

	denied := New(&stubResellerEligibility{eligible: false})
	got, err = denied.IsWalletEligible(7)
	if err != nil {
		t.Fatalf("IsWalletEligible returned error: %v", err)
	}
	if got {
		t.Fatalf("ordinary user must not be eligible")
	}
}

// TestEligibilityRejectsWhenUnavailable 确认端口未装配或查询失败时默认拒绝，
// 避免限制被静默绕过。
func TestEligibilityRejectsWhenUnavailable(t *testing.T) {
	for _, tc := range []struct {
		name string
		elig *Eligibility
	}{
		{name: "适配器未装配", elig: nil},
		{name: "分销端口未装配", elig: New(nil)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := tc.elig.IsWalletEligible(7)
			if err != nil {
				t.Fatalf("IsWalletEligible returned error: %v", err)
			}
			if got {
				t.Fatalf("must deny when eligibility is unavailable")
			}
		})
	}

	failing := New(&stubResellerEligibility{err: errors.New("store unavailable")})
	if _, err := failing.IsWalletEligible(7); err == nil {
		t.Fatalf("lookup failure must surface as error")
	}
}

// TestEligibilityDeniesGuest 确认游客没有余额资格。
func TestEligibilityDeniesGuest(t *testing.T) {
	eligibility := New(&stubResellerEligibility{eligible: true})
	got, err := eligibility.IsWalletEligible(0)
	if err != nil {
		t.Fatalf("IsWalletEligible returned error: %v", err)
	}
	if got {
		t.Fatalf("guest must not be eligible")
	}
}
