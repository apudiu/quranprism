package middleware

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// rateLimitScript counts a request and answers with the count and the milliseconds that
// are left of the window. One script, so that no request can come between the two steps.
var rateLimitScript = redis.NewScript(`
local n = redis.call('INCR', KEYS[1])
local left = redis.call('PTTL', KEYS[1])
if left < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  left = tonumber(ARGV[1])
end
return {n, left}
`)

// KeyFunc derives the bucket key from the request. Returning "" skips the limit.
type KeyFunc func(r *http.Request) string

// IPKeyFunc keys the bucket by the address that RecordClient found. Requests without
// one share a bucket, so that none goes uncounted.
func IPKeyFunc(r *http.Request) string {
	if ip := ClientFromContext(r.Context()).IP; ip.IsValid() {
		return ip.String()
	}
	return "anon"
}

// RateLimit returns a middleware that allows `limit` requests per
// `window` per (scope, key). The Redis key namespace is shared with
// other application caches but prefixed so it can't collide.
//
// Logs the per-request count at debug level; exceeded buckets log at
// warn and return 429.
func RateLimit(rdb *redis.Client, log *slog.Logger, scope string, limit int, window time.Duration, key KeyFunc) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			k := key(r)
			if k == "" {
				next.ServeHTTP(w, r)
				return
			}
			if err := take(r.Context(), rdb, log.With("key", k), scope, k, limit, window); err != nil {
				refuse(w, r, log, err)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// bucket is the key in Redis.
func bucket(scope, key string) string { return "ratelimit:" + scope + ":" + key }

// take counts one request, and answers with a 429 when it is one too many. Whose limit it is, the
// caller gives to the log, or does not.
func take(ctx context.Context, rdb *redis.Client, log *slog.Logger, scope, key string, limit int, window time.Duration) error {
	ctx, cancel := context.WithTimeout(ctx, 100*time.Millisecond)
	defer cancel()
	res, err := rateLimitScript.Run(ctx, rdb, []string{bucket(scope, key)}, window.Milliseconds()).Int64Slice()
	if err == nil && len(res) != 2 {
		err = fmt.Errorf("the script answered %v", res)
	}
	if err != nil {
		// Failing open is the right call: a Redis blip should not
		// take down auth. Log loudly so the on-call sees it.
		log.Warn("rate limit redis err — failing open", "scope", scope, "err", err)
		return nil
	}
	if res[0] > int64(limit) {
		log.Warn("rate limit exceeded", "scope", scope, "count", res[0], "limit", limit)
		return httperr.TooManyRequests("rate_limited", "too many requests; try again later", time.Duration(res[1])*time.Millisecond)
	}
	return nil
}
