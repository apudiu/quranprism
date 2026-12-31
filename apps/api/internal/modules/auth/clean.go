package auth

import (
	"context"
	"time"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
)

// old is what nobody needs any more.
func old(q *sqlcdb.Queries) []personal.Old {
	return []personal.Old{
		{What: "attempts to sign in", Term: personal.LoginAttempts, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteOldLoginAttempts(ctx, sqlcdb.DeleteOldLoginAttemptsParams{Before: before, AtMost: atMost})
		}},
		{What: "expired sessions", Term: personal.SessionsExpired, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteExpiredRefreshSessions(ctx, sqlcdb.DeleteExpiredRefreshSessionsParams{Before: before, AtMost: atMost})
		}},
		{What: "ended sessions", Term: personal.SessionsEnded, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteRevokedRefreshSessions(ctx, sqlcdb.DeleteRevokedRefreshSessionsParams{Before: before, AtMost: atMost})
		}},
		{What: "links that confirm an address", Term: personal.LinksExpired, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteExpiredEmailVerificationTokens(ctx, sqlcdb.DeleteExpiredEmailVerificationTokensParams{Before: before, AtMost: atMost})
		}},
		{What: "links for a new password", Term: personal.LinksExpired, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteExpiredPasswordResetTokens(ctx, sqlcdb.DeleteExpiredPasswordResetTokensParams{Before: before, AtMost: atMost})
		}},
		{What: "changes of address", Term: personal.LinksExpired, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteExpiredEmailChanges(ctx, sqlcdb.DeleteExpiredEmailChangesParams{Before: before, AtMost: atMost})
		}},
	}
}
