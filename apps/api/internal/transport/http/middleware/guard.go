package middleware

import (
	"context"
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
}

// NewGuard is the fx constructor.
func NewGuard(jwtSvc *jwt.Service, accounts AccountChecker, perms PermissionLister, rdb *redis.Client, log *slog.Logger) *Guard {
	return &Guard{jwt: jwtSvc, accounts: accounts, perms: perms, rdb: rdb, log: log}
}

// SignedIn asks for a valid access token and nothing else, without a look into the
// database. It suits what an unconfirmed account may do too. After an account was disabled
// it lets the last token through until that ends, at most 15 minutes later.
func (g *Guard) SignedIn(op huma.Operation) huma.Operation {
	return secured(op, AuthRequired(g.jwt, g.log))
}

// Verified asks for a signed-in user whose address is confirmed and whose account is not
// disabled. Everything that saves or shares something needs it (ACC-2, ACC-7).
func (g *Guard) Verified(op huma.Operation) huma.Operation {
	return secured(op, AuthRequired(g.jwt, g.log), VerifiedRequired(g.accounts, g.log))
}

// Permission asks for what Verified asks for, and this permission.
func (g *Guard) Permission(name string, op huma.Operation) huma.Operation {
	op.Description = "Needs the permission `" + name + "`."
	return secured(op,
		AuthRequired(g.jwt, g.log),
		VerifiedRequired(g.accounts, g.log),
		RequirePermission(g.perms, g.log, name),
	)
}

// Limited allows so many calls in a window from one address.
func (g *Guard) Limited(scope string, limit int, window time.Duration, op huma.Operation) huma.Operation {
	op.Middlewares = append(op.Middlewares, inHuma(RateLimit(g.rdb, g.log, scope, limit, window, IPKeyFunc)))
	return op
}

func secured(op huma.Operation, checks ...func(http.Handler) http.Handler) huma.Operation {
	op.Security = []map[string][]string{{"bearer": {}}}
	for _, check := range checks {
		op.Middlewares = append(op.Middlewares, inHuma(check))
	}
	return op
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

// UserID is the id of the caller. Only for operations behind SignedIn or Permission.
func UserID(ctx context.Context) (uuid.UUID, error) {
	id, err := uuid.Parse(MustIdentity(ctx).UserID)
	if err != nil {
		return uuid.Nil, httperr.Unauthorized()
	}
	return id, nil
}
