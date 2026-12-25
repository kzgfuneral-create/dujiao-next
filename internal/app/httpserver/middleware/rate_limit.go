package middleware

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dujiao-next/internal/i18n"
	"github.com/dujiao-next/internal/logger"
	"github.com/dujiao-next/internal/platform/http/response"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
)

// RateLimitKeyFunc 生成限流 key 的函数
type RateLimitKeyFunc func(*gin.Context) string

// RateLimitRule 限流规则
type RateLimitRule struct {
	Prefix        string
	WindowSeconds int
	MaxRequests   int
	BlockSeconds  int
	MessageKey    string
	// CountFailuresOnly 表示「只对失败请求计数」。
	// 登录类接口用它把「登录尝试次数」变成「登录失败次数」——
	// 否则正常用户反复登录（换设备、session 过期重登）也会被封，
	// 而真正需要防的是爆破失败。
	//
	// 语义：
	//   - 请求进入时先读当前失败次数；达到 MaxRequests 则拒绝（锁定期内不给机会）。
	//   - handler 判定失败后才把失败计数 +1。
	//   - handler 判定成功则把失败计数清零（用户输错一次后登录成功，不该继续累计）。
	CountFailuresOnly bool
}

var rateLimitScript = redis.NewScript(`
local current = redis.call("INCR", KEYS[1])
if current == 1 then
	redis.call("EXPIRE", KEYS[1], ARGV[1])
end
if tonumber(ARGV[2]) > 0 and tonumber(ARGV[3]) > 0 and current == tonumber(ARGV[2]) + 1 then
	redis.call("EXPIRE", KEYS[1], ARGV[3])
end
local ttl = redis.call("TTL", KEYS[1])
return {current, ttl}
`)

// rateLimitPeekScript 只读取当前计数与剩余 TTL，不修改计数。
// 用于「只对失败计数」的规则：请求进来时先读一次当前失败次数决定是否放行，
// 等 handler 判定失败后才真正 INCR。
var rateLimitPeekScript = redis.NewScript(`
local value = redis.call("GET", KEYS[1])
if not value then
	return {0, tonumber(ARGV[1])}
end
local count = tonumber(value)
if not count then
	count = 0
end
local ttl = redis.call("TTL", KEYS[1])
return {count, ttl}
`)

type localRateLimitEntry struct {
	count     int64
	expiresAt time.Time
}

type localRateLimiter struct {
	mu                      sync.Mutex
	entries                 map[string]localRateLimitEntry
	lastCapacityWarningAt   time.Time
	lastRedisFallbackWarnAt time.Time
}

const localRateLimitMaxEntries = 10000
const localRateLimitWarningInterval = time.Minute

func (l *localRateLimiter) increment(key string, rule RateLimitRule, now time.Time) (int64, int64, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.entries == nil {
		l.entries = make(map[string]localRateLimitEntry)
	}

	entry, exists := l.entries[key]
	if exists && (entry.expiresAt.IsZero() || !now.Before(entry.expiresAt)) {
		delete(l.entries, key)
		exists = false
	}
	if !exists {
		if len(l.entries) >= localRateLimitMaxEntries {
			for existingKey, existing := range l.entries {
				if existing.expiresAt.IsZero() || !now.Before(existing.expiresAt) {
					delete(l.entries, existingKey)
				}
			}
		}
		if len(l.entries) >= localRateLimitMaxEntries {
			// 不淘汰仍在窗口内的计数器；容量耗尽时仅拒绝新的 key，
			// 防止攻击者用高基数 IP/标识绕过已有 key 的频率限制。
			ttl := int64(rule.WindowSeconds)
			if ttl < 1 {
				ttl = 1
			}
			shouldWarn := l.lastCapacityWarningAt.IsZero() ||
				now.Sub(l.lastCapacityWarningAt) >= localRateLimitWarningInterval
			if shouldWarn {
				l.lastCapacityWarningAt = now
			}
			return int64(rule.MaxRequests) + 1, ttl, shouldWarn
		}
		entry = localRateLimitEntry{expiresAt: now.Add(time.Duration(rule.WindowSeconds) * time.Second)}
	}
	entry.count++
	if entry.count == int64(rule.MaxRequests)+1 && rule.BlockSeconds > 0 {
		entry.expiresAt = now.Add(time.Duration(rule.BlockSeconds) * time.Second)
	}
	l.entries[key] = entry
	ttl := int64(entry.expiresAt.Sub(now).Seconds())
	if ttl < 1 {
		ttl = 1
	}
	return entry.count, ttl, false
}

// reset 清掉本地兜底计数器里的某个 key。
func (l *localRateLimiter) reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.entries, key)
}

// extendBlock 把计数器的过期时间延长到封锁时长。
// 「只对失败计数」模式下，失败次数达到上限时进入封锁期，
// 封锁期内的后续请求直接被拒（不给尝试机会）。
func (l *localRateLimiter) extendBlock(key string, rule RateLimitRule, now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	entry, ok := l.entries[key]
	if !ok {
		return
	}
	if rule.BlockSeconds <= 0 {
		return
	}
	entry.expiresAt = now.Add(time.Duration(rule.BlockSeconds) * time.Second)
	l.entries[key] = entry
}

// peek 读取当前计数与剩余 TTL，不修改计数。
func (l *localRateLimiter) peek(key string, now time.Time) (int64, int64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	entry, ok := l.entries[key]
	if !ok {
		return 0, 0
	}
	if !entry.expiresAt.IsZero() && !now.Before(entry.expiresAt) {
		delete(l.entries, key)
		return 0, 0
	}
	ttl := int64(entry.expiresAt.Sub(now).Seconds())
	if ttl < 1 {
		ttl = 1
	}
	return entry.count, ttl
}

func (l *localRateLimiter) shouldWarnRedisFallback(now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.lastRedisFallbackWarnAt.IsZero() &&
		now.Sub(l.lastRedisFallbackWarnAt) < localRateLimitWarningInterval {
		return false
	}
	l.lastRedisFallbackWarnAt = now
	return true
}

// RateLimitMiddleware Redis 频率限制中间件。
// Redis 未配置或运行时暂时不可用时使用进程内兜底；该兜底仅对当前实例生效，
// 多实例部署必须配置共享 Redis 才能获得全局一致的计数。Redis 故障降级和
// 本地容量耗尽都会输出节流后的 warning，避免故障期间产生日志洪泛。
func RateLimitMiddleware(client *redis.Client, rule RateLimitRule, keyFunc RateLimitKeyFunc) gin.HandlerFunc {
	local := &localRateLimiter{}
	return func(c *gin.Context) {
		if rule.WindowSeconds <= 0 || rule.MaxRequests <= 0 {
			c.Next()
			return
		}

		key := ""
		if keyFunc != nil {
			key = strings.TrimSpace(keyFunc(c))
		}
		if key == "" {
			key = c.ClientIP()
		}
		if rule.Prefix != "" {
			key = fmt.Sprintf("%s:%s", rule.Prefix, key)
		}

		var count, ttlSeconds int64
		now := time.Now()
		incrementLocal := func() {
			var capacityWarning bool
			count, ttlSeconds, capacityWarning = local.increment(key, rule, now)
			if capacityWarning {
				logger.Warnw(
					"rate_limit_local_capacity_exhausted",
					"prefix", rule.Prefix,
					"max_entries", localRateLimitMaxEntries,
					"window_seconds", rule.WindowSeconds,
				)
			}
		}
		// incrementCounter 递增计数并回填 count / ttlSeconds；Redis 不可用时降级到本地兜底。
		incrementCounter := func() {
			if client == nil {
				incrementLocal()
				return
			}
			result, err := rateLimitScript.Run(
				c.Request.Context(),
				client,
				[]string{key},
				rule.WindowSeconds,
				rule.MaxRequests,
				rule.BlockSeconds,
			).Result()
			if err != nil {
				if local.shouldWarnRedisFallback(now) {
					logger.Warnw("rate_limit_redis_fallback", "prefix", rule.Prefix, "error", err)
				}
				incrementLocal()
				return
			}
			values, ok := result.([]interface{})
			if !ok || len(values) < 2 {
				if local.shouldWarnRedisFallback(now) {
					logger.Warnw(
						"rate_limit_redis_fallback",
						"prefix", rule.Prefix,
						"error", fmt.Sprintf("unexpected result shape %T", result),
					)
				}
				incrementLocal()
				return
			}
			count, ok = toInt64(values[0])
			if !ok {
				if local.shouldWarnRedisFallback(now) {
					logger.Warnw(
						"rate_limit_redis_fallback",
						"prefix", rule.Prefix,
						"error", fmt.Sprintf("invalid count type %T", values[0]),
					)
				}
				incrementLocal()
				return
			}
			ttlSeconds, _ = toInt64(values[1])
		}
		// peekCounter 只读当前计数与剩余 TTL，不修改计数。
		peekCounter := func() (int64, int64) {
			if client == nil {
				return local.peek(key, now)
			}
			result, err := rateLimitPeekScript.Run(
				c.Request.Context(),
				client,
				[]string{key},
				rule.WindowSeconds,
			).Result()
			if err != nil {
				if local.shouldWarnRedisFallback(now) {
					logger.Warnw("rate_limit_redis_fallback", "prefix", rule.Prefix, "error", err)
				}
				return local.peek(key, now)
			}
			values, ok := result.([]interface{})
			if !ok || len(values) < 2 {
				if local.shouldWarnRedisFallback(now) {
					logger.Warnw(
						"rate_limit_redis_fallback",
						"prefix", rule.Prefix,
						"error", fmt.Sprintf("unexpected result shape %T", result),
					)
				}
				return local.peek(key, now)
			}
			peeked, ok := toInt64(values[0])
			if !ok {
				if local.shouldWarnRedisFallback(now) {
					logger.Warnw(
						"rate_limit_redis_fallback",
						"prefix", rule.Prefix,
						"error", fmt.Sprintf("invalid count type %T", values[0]),
					)
				}
				return local.peek(key, now)
			}
			peekedTTL, _ := toInt64(values[1])
			return peeked, peekedTTL
		}
		// resetCounter 清零计数（成功后调用）。
		resetCounter := func() {
			if client != nil {
				if err := client.Del(c.Request.Context(), key).Err(); err != nil {
					logger.Warnw("rate_limit_reset_failed", "prefix", rule.Prefix, "error", err)
				}
			}
			local.reset(key)
		}
		// extendBlock 把计数器切到封锁时长。
		extendBlock := func() {
			if client != nil {
				if err := client.Expire(c.Request.Context(), key, time.Duration(rule.BlockSeconds)*time.Second).Err(); err != nil {
					logger.Warnw("rate_limit_block_failed", "prefix", rule.Prefix, "error", err)
				}
			}
			local.extendBlock(key, rule, now)
		}
		// respondLimited 输出限流响应。ttl 为负表示键没有过期时间，按整个窗口等；
		// 0 是 Redis 四舍五入后的「不到半秒」，落到下面按 1 秒处理，
		// 否则 Retry-After 会让下游白等一整个窗口。
		respondLimited := func(ttl int64) {
			waitSeconds := int(ttl)
			if ttl < 0 {
				waitSeconds = rule.WindowSeconds
			}
			if waitSeconds < 1 {
				waitSeconds = 1
			}
			msgKey := strings.TrimSpace(rule.MessageKey)
			if msgKey == "" {
				msgKey = "error.rate_limited"
			}
			msg := i18n.Sprintf(i18n.ResolveLocale(c), msgKey, waitSeconds)
			// 标准重试提示：下游适配器据此等待而不是盲目重试。
			c.Header("Retry-After", strconv.Itoa(waitSeconds))
			if isChannelAPIRequest(c) {
				response.ChannelError(c, http.StatusTooManyRequests, response.CodeTooManyRequests, msg, "rate_limit_exceeded")
			} else {
				response.ErrorWithHTTPStatus(c, http.StatusTooManyRequests, response.CodeTooManyRequests, msg)
			}
			c.Abort()
		}

		if rule.CountFailuresOnly {
			// 「只对失败计数」：请求进来时先读失败次数，达到上限直接拒绝（锁定期内不给机会）；
			// handler 判定失败后才 +1；判定成功则清零。
			// 这样正常用户反复登录不会被封，而连续失败仍然会被限流。
			peeked, peekedTTL := peekCounter()
			if peeked >= int64(rule.MaxRequests) {
				respondLimited(peekedTTL)
				return
			}

			c.Next()

			// 成功响应不写 response_status_code；业务失败由 response.Error 写入非 0 业务码。
			if c.GetInt("response_status_code") != 0 || c.IsAborted() {
				incrementCounter()
				// 失败次数达到上限：进入封锁期，封锁期内直接拒绝后续请求。
				if count >= int64(rule.MaxRequests) && rule.BlockSeconds > 0 {
					extendBlock()
				}
				return
			}
			resetCounter()
			return
		}

		incrementCounter()
		if count > int64(rule.MaxRequests) {
			respondLimited(ttlSeconds)
			return
		}

		c.Next()
	}
}

func isChannelAPIRequest(c *gin.Context) bool {
	if c == nil || c.Request == nil {
		return false
	}
	return strings.HasPrefix(c.Request.URL.Path, "/api/v1/channel")
}

// KeyByIP 使用 IP 作为限流 key
func KeyByIP(c *gin.Context) string {
	return c.ClientIP()
}

// KeyByUserIDAndIP isolates authenticated mutation limits by both account and
// source IP. It falls back to IP when authentication context is unavailable.
func KeyByUserIDAndIP(c *gin.Context) string {
	if c == nil {
		return ""
	}
	userID, exists := c.Get("user_id")
	if !exists {
		return c.ClientIP()
	}
	return fmt.Sprintf("%v|%s", userID, c.ClientIP())
}

// KeyByIPAndHeader 以 "IP|header 值" 作为限流 key。
// 限流位于鉴权之前，header 未经校验，因此计数必须同时绑定来源 IP。
func KeyByIPAndHeader(header string) RateLimitKeyFunc {
	return func(c *gin.Context) string {
		value := c.GetHeader(header)
		if len(value) > 128 {
			value = value[:128]
		}
		if value == "" {
			return c.ClientIP()
		}
		return c.ClientIP() + "|" + value
	}
}

// KeyByUpstreamApiKey 使用 "IP|上游 API Key" 作为限流 key
func KeyByUpstreamApiKey(c *gin.Context) string {
	return KeyByIPAndHeader("Dujiao-Next-Api-Key")(c)
}

// KeyByIPAndJSONField 使用 IP + JSON 字段作为限流 key
func KeyByIPAndJSONField(field string) RateLimitKeyFunc {
	return func(c *gin.Context) string {
		value := strings.ToLower(strings.TrimSpace(readJSONField(c, field)))
		if value == "" {
			return c.ClientIP()
		}
		return fmt.Sprintf("%s|%s", value, c.ClientIP())
	}
}

func readJSONField(c *gin.Context, field string) string {
	if c == nil || c.Request == nil || c.Request.Body == nil {
		return ""
	}
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		return ""
	}
	c.Request.Body = io.NopCloser(bytes.NewBuffer(body))
	if len(body) == 0 {
		return ""
	}
	var payload map[string]interface{}
	if err := json.Unmarshal(body, &payload); err != nil {
		return ""
	}
	value, ok := payload[field]
	if !ok {
		return ""
	}
	if text, ok := value.(string); ok {
		return strings.TrimSpace(text)
	}
	return ""
}

func toInt64(value interface{}) (int64, bool) {
	switch v := value.(type) {
	case int64:
		return v, true
	case int:
		return int64(v), true
	case int32:
		return int64(v), true
	case int16:
		return int64(v), true
	case int8:
		return int64(v), true
	case uint64:
		return int64(v), true
	case uint32:
		return int64(v), true
	case uint16:
		return int64(v), true
	case uint8:
		return int64(v), true
	case float64:
		return int64(v), true
	case float32:
		return int64(v), true
	default:
		return 0, false
	}
}
