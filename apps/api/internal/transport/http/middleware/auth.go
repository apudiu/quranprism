package middleware

import (
	"context"
	"log/slog"
	"net/http"
	"strings"

	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// Identity is the authenticated principal extracted from the access
// token. Handlers read it via IdentityFromContext (cheap O(1) lookup,
// no DB hit). Domain modules that need the full user record load it
// from the user service themselves.
type Identity struct {
	UserID string // user UUID, stringified
}

type identityKey struct{}

// IdentityFromContext returns the principal attached by AuthRequired.
// Handlers should treat the second-return false as a programming
// mistake — AuthRequired wouldn't have called next without it.
func IdentityFromContext(ctx context.Context) (Identity, bool) {
	id, ok := ctx.Value(identityKey{}).(Identity)
	return id, ok
}

// MustIdentity panics when the context has no Identity. Use inside
// handlers behind AuthRequired so the missing-identity case is a clear
// programmer error rather than a 401 leaking from a misconfigured route.
func MustIdentity(ctx context.Context) Identity {
	id, ok := IdentityFromContext(ctx)
	if !ok {
		panic("middleware: missing identity in context — route not behind AuthRequired?")
	}
	return id
}

// AuthRequired validates the `Authorization: Bearer <jwt>` header and
// attaches the resulting Identity to the request context. Rejects with
// 401 on any failure (missing header, wrong scheme, bad token).
func AuthRequired(jwtSvc *jwt.Service, log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authz := r.Header.Get("Authorization")
			const prefix = "Bearer "
			if !strings.HasPrefix(authz, prefix) {
				refuse(w, r, log, httperr.Unauthorized())
				return
			}
			token := strings.TrimPrefix(authz, prefix)
			sub, err := jwtSvc.Verify(token)
			if err != nil {
				refuse(w, r, log, httperr.Unauthorized())
				return
			}
			ctx := context.WithValue(r.Context(), identityKey{}, Identity{UserID: sub})
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// refuse ends a request with an error, in the form that every error has.
func refuse(w http.ResponseWriter, r *http.Request, log *slog.Logger, err error) {
	httperr.Write(w, r, log, chimiddleware.GetReqID(r.Context()), err)
}

// AccountChecker is what the Guard needs of the user module. Each answers with nil, or with
// the error that says why not.
type AccountChecker interface {
	// CheckEnabled refuses accounts that are disabled (ACC-7).
	CheckEnabled(ctx context.Context, id uuid.UUID) error
	// CheckAccount also refuses those without a confirmed address (ACC-2).
	CheckAccount(ctx context.Context, id uuid.UUID) error
}

// accountRequired has to run after AuthRequired.
func accountRequired(check func(context.Context, uuid.UUID) error, log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id, err := UserID(r.Context())
			if err == nil {
				err = check(r.Context(), id)
			}
			if err != nil {
				refuse(w, r, log, err)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
