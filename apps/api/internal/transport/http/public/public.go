// Package public answers what everybody may read without signing in. Such an answer is the
// same for everybody, so that caches may keep it (tasks/plans/V1-CONTRACTS.md, 7). CORS for
// these addresses is in middleware.CORS.
package public

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
)

// Query is embedded in the input of a public read.
type Query struct {
	IfNoneMatch string `header:"If-None-Match" hidden:"true"`
}

// Resolve satisfies huma.Resolver. One thing has one address, or a cache keeps several copies
// of it and somebody who empties it forgets one: a number in the path is written as we write
// it, not as 01 or +1, and nothing is escaped that needs no escaping.
func (q *Query) Resolve(ctx huma.Context) []error {
	u := ctx.URL()
	for _, p := range ctx.Operation().Parameters {
		if p.In != "path" || p.Schema.Type != huma.TypeInteger {
			continue
		}
		raw := ctx.Param(p.Name)
		n, err := strconv.ParseInt(raw, 10, 64)
		if err == nil && (strconv.FormatInt(n, 10) != raw || u.RawPath != "") {
			return []error{&huma.ErrorDetail{Location: "path." + p.Name, Message: "expected a number without sign, leading zeros or escapes"}}
		}
	}
	return nil
}

var _ huma.Resolver = (*Query)(nil)

// Answer is the output of a public read.
type Answer[T any] struct {
	Status       int
	ETag         string `header:"ETag"`
	CacheControl string `header:"Cache-Control"`
	Body         T
}

// Of answers with a body that caches may keep for maxAge, or with 304 when the caller has
// that very body already.
func Of[T any](q Query, maxAge time.Duration, body T) (*Answer[T], error) {
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, fmt.Errorf("public: %w", err)
	}
	sum := sha256.Sum256(raw)
	out := &Answer[T]{
		Status: http.StatusOK, Body: body,
		ETag:         `"` + hex.EncodeToString(sum[:16]) + `"`,
		CacheControl: "public, max-age=" + strconv.Itoa(int(maxAge.Seconds())),
	}
	if q.has(out.ETag) {
		out.Status = http.StatusNotModified // Huma sends no body with it
	}
	return out, nil
}

// has compares as RFC 9110 wants it for reads: a cache on the way may have made the tag a
// weak one when it packed the body.
func (q Query) has(etag string) bool {
	for tag := range strings.SplitSeq(q.IfNoneMatch, ",") {
		if tag = strings.TrimSpace(tag); tag == "*" || strings.TrimPrefix(tag, "W/") == etag {
			return true
		}
	}
	return false
}
