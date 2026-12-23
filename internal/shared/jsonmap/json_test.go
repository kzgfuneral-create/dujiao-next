package jsonmap

import (
	"database/sql"
	"path/filepath"
	"reflect"
	"testing"

	_ "github.com/glebarez/go-sqlite"
)

func TestJSONDatabaseRoundTrip(t *testing.T) {
	original := JSON{
		"enabled": true,
		"name":    "storefront",
		"nested":  map[string]interface{}{"count": float64(2)},
	}

	encoded, err := original.Value()
	if err != nil {
		t.Fatalf("encode JSON value: %v", err)
	}

	var decoded JSON
	if err := decoded.Scan(encoded); err != nil {
		t.Fatalf("scan JSON value: %v", err)
	}
	if !reflect.DeepEqual(decoded, original) {
		t.Fatalf("JSON round trip mismatch\nwant: %#v\ngot:  %#v", original, decoded)
	}
}

func TestJSONScanNilCreatesEmptyObject(t *testing.T) {
	value := JSON{"stale": true}
	if err := value.Scan(nil); err != nil {
		t.Fatalf("scan nil JSON: %v", err)
	}
	if value == nil || len(value) != 0 {
		t.Fatalf("scan nil should create an empty object, got %#v", value)
	}
}

func TestJSONNilDatabaseValueStaysNull(t *testing.T) {
	var value JSON
	encoded, err := value.Value()
	if err != nil {
		t.Fatalf("encode nil JSON: %v", err)
	}
	if encoded != nil {
		t.Fatalf("nil JSON should produce a NULL driver value, got %#v", encoded)
	}
}

func TestJSONScanAcceptsTextStoredJSON(t *testing.T) {
	// SQLite 对 TEXT 存储的 JSON 列返回 string，只认 []byte 会静默丢数据。
	source := `{"auth_token":"token-value","enabled":true}`

	var value JSON
	if err := value.Scan(source); err != nil {
		t.Fatalf("scan text stored JSON: %v", err)
	}
	if value["auth_token"] != "token-value" {
		t.Fatalf("expected auth_token to survive scan, got %#v", value)
	}
	if value["enabled"] != true {
		t.Fatalf("expected enabled to survive scan, got %#v", value)
	}
}

func TestJSONScanRejectsUnsupportedSourceType(t *testing.T) {
	var value JSON
	if err := value.Scan(42); err == nil {
		t.Fatalf("expected an error for an unsupported source type, got value %#v", value)
	}
}

func TestJSONScanRejectsMalformedJSON(t *testing.T) {
	var value JSON
	if err := value.Scan("{not json"); err == nil {
		t.Fatalf("expected an error for malformed JSON, got value %#v", value)
	}
}

// TestJSONScanAgainstSQLiteStorageClasses 覆盖生产故障根因：
// SQLite 对 BLOB 存储返回 []byte、对 TEXT 存储返回 string，
// 两种存储形态都必须能读出同样的 JSON 内容。
func TestJSONScanAgainstSQLiteStorageClasses(t *testing.T) {
	dir := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(dir, "jsonmap.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()

	if _, err := db.Exec(`CREATE TABLE samples (id INTEGER PRIMARY KEY, payload BLOB)`); err != nil {
		t.Fatalf("create table: %v", err)
	}
	payload := `{"auth_token":"token-value","channels":["email","telegram"]}`
	if _, err := db.Exec(`INSERT INTO samples (id, payload) VALUES (1, ?)`, []byte(payload)); err != nil {
		t.Fatalf("insert blob row: %v", err)
	}
	if _, err := db.Exec(`INSERT INTO samples (id, payload) VALUES (2, CAST(? AS TEXT))`, payload); err != nil {
		t.Fatalf("insert text row: %v", err)
	}

	rows, err := db.Query(`SELECT id, payload FROM samples ORDER BY id`)
	if err != nil {
		t.Fatalf("query samples: %v", err)
	}
	defer rows.Close()

	seen := 0
	for rows.Next() {
		var id int
		var raw interface{}
		if err := rows.Scan(&id, &raw); err != nil {
			t.Fatalf("scan row %d: %v", id, err)
		}
		var value JSON
		if err := value.Scan(raw); err != nil {
			t.Fatalf("scan JSON for row %d (raw type %T): %v", id, raw, err)
		}
		if value["auth_token"] != "token-value" {
			t.Fatalf("row %d lost auth_token, got %#v", id, value)
		}
		seen++
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate rows: %v", err)
	}
	if seen != 2 {
		t.Fatalf("expected 2 rows, got %d", seen)
	}
}
