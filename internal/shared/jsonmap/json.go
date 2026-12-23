// Package jsonmap provides the shared JSON object value used at persistence
// and transport boundaries. It is deliberately independent from GORM models
// and business modules so bounded contexts do not need to import a global
// models package merely to exchange arbitrary JSON objects.
package jsonmap

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// JSON is a JSON object with database/sql serialization support.
type JSON map[string]interface{}

// Value implements driver.Valuer.
func (value JSON) Value() (driver.Value, error) {
	if value == nil {
		return nil, nil
	}
	return json.Marshal(value)
}

// Scan implements sql.Scanner.
//
// 数据库驱动返回的原始类型取决于该列的存储类别：SQLite 对 BLOB 存储返回
// []byte，对 TEXT 存储返回 string。若只接受 []byte，遇到 TEXT 存储的 JSON 会
// 静默丢弃数据（返回 nil 且目标保持零值），表现为配置读出来是空的。
// 这里统一兼容 string / []byte / json.RawMessage，并对无法解析的类型报错，
// 避免静默丢数据。
func (value *JSON) Scan(source interface{}) error {
	if source == nil {
		*value = make(JSON)
		return nil
	}
	var raw []byte
	switch typed := source.(type) {
	case []byte:
		raw = typed
	case string:
		raw = []byte(typed)
	case json.RawMessage:
		raw = typed
	default:
		return fmt.Errorf("jsonmap: unsupported scan source type %T", source)
	}
	if len(raw) == 0 {
		*value = make(JSON)
		return nil
	}
	decoded := make(JSON)
	if err := json.Unmarshal(raw, &decoded); err != nil {
		return fmt.Errorf("jsonmap: decode json: %w", err)
	}
	*value = decoded
	return nil
}
