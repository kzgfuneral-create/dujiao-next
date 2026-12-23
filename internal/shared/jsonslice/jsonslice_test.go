package jsonslice

import (
	"reflect"
	"testing"
)

func TestStringsValueAndScan(t *testing.T) {
	value, err := (Strings{"alpha", "beta"}).Value()
	if err != nil {
		t.Fatalf("encode strings: %v", err)
	}
	var decoded Strings
	if err := decoded.Scan(value); err != nil {
		t.Fatalf("scan strings: %v", err)
	}
	if !reflect.DeepEqual(decoded, Strings{"alpha", "beta"}) {
		t.Fatalf("unexpected strings: %#v", decoded)
	}
	if err := decoded.Scan(nil); err != nil || decoded == nil || len(decoded) != 0 {
		t.Fatalf("nil scan must yield an empty non-nil slice: %#v err=%v", decoded, err)
	}
}

func TestUintsValueAndScan(t *testing.T) {
	value, err := (Uints{1, 2}).Value()
	if err != nil {
		t.Fatalf("encode uints: %v", err)
	}
	var decoded Uints
	if err := decoded.Scan(value); err != nil {
		t.Fatalf("scan uints: %v", err)
	}
	if !reflect.DeepEqual(decoded, Uints{1, 2}) {
		t.Fatalf("unexpected uints: %#v", decoded)
	}
}

func TestStringsScanAcceptsTextStoredJSON(t *testing.T) {
	var decoded Strings
	if err := decoded.Scan(`["a","b"]`); err != nil {
		t.Fatalf("scan text stored strings: %v", err)
	}
	if !reflect.DeepEqual(decoded, Strings{"a", "b"}) {
		t.Fatalf("unexpected strings: %#v", decoded)
	}
}

func TestUintsScanAcceptsTextStoredJSON(t *testing.T) {
	var decoded Uints
	if err := decoded.Scan(`[3,4]`); err != nil {
		t.Fatalf("scan text stored uints: %v", err)
	}
	if !reflect.DeepEqual(decoded, Uints{3, 4}) {
		t.Fatalf("unexpected uints: %#v", decoded)
	}
}

func TestScanRejectsUnsupportedSourceType(t *testing.T) {
	var strings Strings
	if err := strings.Scan(7); err == nil {
		t.Fatalf("expected an error for an unsupported source type")
	}
	var uints Uints
	if err := uints.Scan(7); err == nil {
		t.Fatalf("expected an error for an unsupported source type")
	}
}
