package middleware

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"

	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// Guard says who may call an operation. Each method returns the operation with the
// checks and the matching entry in the OpenAPI document, so that the two cannot differ.
type Guard struct {
	jwt      *jwt.Service
	accounts AccountChecker
	perms    PermissionLister
	rdb      *redis.Client
	log      *slog.Logger
	uploads  chan struct{} // a place for each that is running
}

// NewGuard is the fx constructor.
func NewGuard(jwtSvc *jwt.Service, accounts AccountChecker, perms PermissionLister, rdb *redis.Client, log *slog.Logger) *Guard {
	return &Guard{jwt: jwtSvc, accounts: accounts, perms: perms, rdb: rdb, log: log, uploads: make(chan struct{}, uploadsAtOnce)}
}

// SignedIn asks for a valid access token and nothing else, without a look into the
// database. It is for reading only: after an account was disabled it lets the last token
// through until that ends, at most 15 minutes later.
func (g *Guard) SignedIn(op huma.Operation) huma.Operation {
	return secured(op, AuthRequired(g.jwt, g.log))
}

// Active asks for a signed-in user whose account is not disabled (ACC-7). Every operation
// that writes needs at least this. It suits what an unconfirmed account may do too.
func (g *Guard) Active(op huma.Operation) huma.Operation {
	return secured(op, AuthRequired(g.jwt, g.log), accountRequired(g.accounts.CheckEnabled, g.log))
}

// Verified also asks for a confirmed address. Everything that saves or shares something
// needs it (ACC-2).
func (g *Guard) Verified(op huma.Operation) huma.Operation {
	return secured(op, AuthRequired(g.jwt, g.log), accountRequired(g.accounts.CheckAccount, g.log))
}

// Permission asks for what Verified asks for, and this permission.
func (g *Guard) Permission(name string, op huma.Operation) huma.Operation {
	op.Description = "Needs the permission `" + name + "`."
	return secured(op,
		AuthRequired(g.jwt, g.log),
		accountRequired(g.accounts.CheckAccount, g.log),
		RequirePermission(g.perms, g.log, name),
	)
}

// Limited allows so many calls in a window from one address.
func (g *Guard) Limited(scope string, limit int, window time.Duration, op huma.Operation) huma.Operation {
	op.Middlewares = append(op.Middlewares, inHuma(RateLimit(g.rdb, g.log, scope, limit, window, IPKeyFunc)))
	return op
}

// PersonLimit is a limit that counts for one person, wherever they are: for an account, or for
// an email address in a body. There is no other way to make one than NewPersonLimit, so that
// Forget knows all of them.
type PersonLimit struct {
	scope  string
	limit  int
	window time.Duration
}

var personLimits []PersonLimit

// NewPersonLimit is for package variables.
func NewPersonLimit(scope string, limit int, window time.Duration) PersonLimit {
	l := PersonLimit{scope, limit, window}
	personLimits = append(personLimits, l)
	return l
}

// Allow is Limited for a person. Redis gets the id or the address only as a hash.
func (g *Guard) Allow(ctx context.Context, l PersonLimit, who string) error {
	return take(ctx, g.rdb, g.log, l.scope, hashed(who), l.limit, l.window)
}

// Forget deletes everything that is counted for these ids and addresses.
func (g *Guard) Forget(ctx context.Context, who ...string) error {
	var keys []string
	for _, l := range personLimits {
		for _, w := range who {
			keys = append(keys, bucket(l.scope, hashed(w)))
		}
	}
	if err := g.rdb.Del(ctx, keys...).Err(); err != nil {
		return fmt.Errorf("middleware: forget limits: %w", err)
	}
	return nil
}

func hashed(who string) string {
	sum := sha256.Sum256([]byte(who))
	return hex.EncodeToString(sum[:])
}

func secured(op huma.Operation, checks ...func(http.Handler) http.Handler) huma.Operation {
	op.Security = []map[string][]string{{"bearer": {}}}
	for _, check := range append([]func(http.Handler) http.Handler{notStored}, checks...) {
		op.Middlewares = append(op.Middlewares, inHuma(check))
	}
	return op
}

// notStored keeps what one person gets out of every cache: that of a CDN, and that of a
// browser which somebody else uses next.
func notStored(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		next.ServeHTTP(w, r)
	})
}

// inHuma runs ordinary middleware on one operation. What it puts into the request's
// context reaches the next one and the handler.
func inHuma(mw func(http.Handler) http.Handler) func(huma.Context, func(huma.Context)) {
	return func(ctx huma.Context, next func(huma.Context)) {
		r, w := humachi.Unwrap(ctx)
		mw(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			next(huma.WithContext(ctx, r.Context()))
		})).ServeHTTP(w, r.WithContext(ctx.Context()))
	}
}

// UserID is the id of the caller. Only for operations behind a check of the Guard.
func UserID(ctx context.Context) (uuid.UUID, error) {
	id, err := uuid.Parse(MustIdentity(ctx).UserID)
	if err != nil {
		return uuid.Nil, httperr.Unauthorized()
	}
	return id, nil
}
