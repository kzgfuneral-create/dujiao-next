package application

import (
	"testing"

	orderdomain "github.com/dujiao-next/internal/modules/order/domain"
	"github.com/dujiao-next/internal/shared/jsonmap"
)

// TestPhoneDigitsSuffixMatches 手机号后四位匹配。
//
// 游客支付鉴权依赖订单项人工交付表单里的手机号末四位，
// 因此要覆盖带国际区号、空格、横杠、短值等常见形态。
func TestPhoneDigitsSuffixMatches(t *testing.T) {
	cases := []struct {
		phone string
		last4 string
		want  bool
	}{
		{phone: "13800001234", last4: "1234", want: true},
		{phone: "+8613800001234", last4: "1234", want: true},
		{phone: "138 0000 1234", last4: "1234", want: true},
		{phone: "138-0000-1234", last4: "1234", want: true},
		{phone: "+86 138-0000-1234", last4: "1234", want: true},
		{phone: "13800001234", last4: "0000", want: false},
		{phone: "13800001234", last4: "9999", want: false},
		// 数字不足 4 位：短值不能被误判为匹配
		{phone: "111", last4: "1111", want: false},
		{phone: "1380000123", last4: "0123", want: true},
		// 后四位参数非法
		{phone: "13800001234", last4: "123", want: false},
		{phone: "13800001234", last4: "12345", want: false},
		{phone: "13800001234", last4: "abcd", want: false},
		{phone: "", last4: "1234", want: false},
	}

	for _, tc := range cases {
		if got := phoneDigitsSuffixMatches(tc.phone, tc.last4); got != tc.want {
			t.Errorf("phoneDigitsSuffixMatches(%q, %q) = %v, want %v", tc.phone, tc.last4, got, tc.want)
		}
	}
}

// TestIsValidPhoneSuffix 后四位参数必须是恰好 4 位纯数字。
func TestIsValidPhoneSuffix(t *testing.T) {
	valid := []string{"0000", "1234", "9999"}
	for _, v := range valid {
		if !isValidPhoneSuffix(v) {
			t.Errorf("isValidPhoneSuffix(%q) = false, want true", v)
		}
	}

	invalid := []string{"", "1", "123", "12345", "abcd", "12a4", "12 4", "１２３４"}
	for _, v := range invalid {
		if isValidPhoneSuffix(v) {
			t.Errorf("isValidPhoneSuffix(%q) = true, want false", v)
		}
	}
}

// TestOrderMatchesPhoneSuffix 覆盖父单、子单与无手机号三种情况。
func TestOrderMatchesPhoneSuffix(t *testing.T) {
	submission := func(phone string) jsonmap.JSON {
		return jsonmap.JSON{"receiver_phone": phone}
	}

	t.Run("父单订单项命中", func(t *testing.T) {
		order := &orderdomain.Order{
			Items: []orderdomain.OrderItem{{ManualFormSubmissionJSON: submission("13800001234")}},
		}
		if !orderMatchesPhoneSuffix(order, "1234") {
			t.Fatal("orderMatchesPhoneSuffix = false, want true")
		}
		if orderMatchesPhoneSuffix(order, "0000") {
			t.Fatal("orderMatchesPhoneSuffix = true for wrong suffix, want false")
		}
	})

	t.Run("父单字段在子单上也要命中", func(t *testing.T) {
		// 父单聚合后 items 可能已带子单副本；这里直接用子单承载字段验证。
		order := &orderdomain.Order{
			Children: []orderdomain.Order{{
				Items: []orderdomain.OrderItem{{ManualFormSubmissionJSON: submission("+8613800001234")}},
			}},
		}
		if !orderMatchesPhoneSuffix(order, "1234") {
			t.Fatal("orderMatchesPhoneSuffix = false, want true")
		}
	})

	t.Run("没有任何手机号字段时一律不通过", func(t *testing.T) {
		// 自动交付订单没有人工交付表单，也没有手机号：
		// 不能把空 last4 视为已鉴权，必须拒绝。
		order := &orderdomain.Order{
			Items: []orderdomain.OrderItem{{ManualFormSubmissionJSON: jsonmap.JSON{}}},
		}
		if orderMatchesPhoneSuffix(order, "1234") {
			t.Fatal("orderMatchesPhoneSuffix = true without any phone field, want false")
		}
		if orderMatchesPhoneSuffix(nil, "1234") {
			t.Fatal("orderMatchesPhoneSuffix(nil) = true, want false")
		}
	})

	t.Run("非字符串字段值被忽略", func(t *testing.T) {
		order := &orderdomain.Order{
			Items: []orderdomain.OrderItem{{
				ManualFormSubmissionJSON: jsonmap.JSON{"receiver_phone": 13800001234},
			}},
		}
		if orderMatchesPhoneSuffix(order, "1234") {
			t.Fatal("orderMatchesPhoneSuffix = true for non-string phone, want false")
		}
	})
}
