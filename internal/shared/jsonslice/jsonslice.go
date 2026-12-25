package jsonslice

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// Strings is a JSON-backed string slice suitable for SQL value/scan contracts.
type Strings []string

func (items Strings) Value() (driver.Value, error) {
	if items == nil {
		return nil, nil
	}
	return json.Marshal(items)
}

// Scan 实现 sql.Scanner，兼容驱动返回的 []byte / string 两种 JSON 存储形态。
func (items *Strings) Scan(value interface{}) error {
	if value == nil {
		*items = Strings{}
		return nil
	}
	data, err := rawJSONBytes(value)
	if err != nil {
		return err
	}
	if len(data) == 0 {
		*items = Strings{}
		return nil
	}
	return json.Unmarshal(data, items)
}

// Uints is a JSON-backed unsigned-integer slice suitable for SQL value/scan contracts.
type Uints []uint

func (items Uints) Value() (driver.Value, error) {
	if items == nil {
		return nil, nil
	}
	return json.Marshal(items)
}

// Scan 实现 sql.Scanner，兼容驱动返回的 []byte / string 两种 JSON 存储形态。
func (items *Uints) Scan(value interface{}) error {
	if value == nil {
		*items = Uints{}
		return nil
	}
	data, err := rawJSONBytes(value)
	if err != nil {
		return err
	}
	if len(data) == 0 {
		*items = Uints{}
		return nil
	}
	return json.Unmarshal(data, items)
}

// rawJSONBytes 把驱动返回的原始值归一化为 JSON 字节。
//
// SQLite 对 BLOB 存储返回 []byte，对 TEXT 存储返回 string；只接受 []byte
// 会让 TEXT 存储的数据被静默丢弃。
func rawJSONBytes(value interface{}) ([]byte, error) {
	switch typed := value.(type) {
	case []byte:
		return typed, nil
	case string:
		return []byte(typed), nil
	case json.RawMessage:
		return typed, nil
	default:
		return nil, fmt.Errorf("jsonslice: unsupported scan source type %T", value)
	}
}
