package auth

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// ACC-9: so many failures in a row, all within the window, lock the address for the
// length of the window, counted from the last of them.
const (
	lockoutThreshold = 10
	lockoutWindow    = 15 * time.Minute
)

// lockedFor says how long the address stays locked, 0 when it is not. last holds the
// newest attempts first, at most lockoutThreshold of them.
func lockedFor(last []sqlcdb.LastLoginAttemptsRow) time.Duration {
	if len(last) < lockoutThreshold {
		return 0
	}
	for _, a := range last {
		if a.Succeeded {
			return 0
		}
	}
	age := func(a sqlcdb.LastLoginAttemptsRow) time.Duration {
		return time.Duration(a.Age * float64(time.Second))
	}
	newest, oldest := age(last[0]), age(last[lockoutThreshold-1])
	if oldest-newest > lockoutWindow {
		return 0
	}
	return max(lockoutWindow-newest, 0)
}

// beginAttempt counts a sign-in before its password is looked at. It stays a failure
// until it is marked otherwise; attempts sent all at once are therefore counted too. It
// does not matter whether the address has an account.
func (s *Service) beginAttempt(ctx context.Context, email string) (uuid.UUID, error) {
	var id uuid.UUID
	err := db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		if err := q.LockLoginAttempts(ctx, email); err != nil {
			return fmt.Errorf("auth: lock attempts: %w", err)
		}
		last, err := q.LastLoginAttempts(ctx, sqlcdb.LastLoginAttemptsParams{Email: email, Limit: lockoutThreshold})
		if err != nil {
			return fmt.Errorf("auth: last attempts: %w", err)
		}
		if left := lockedFor(last); left > 0 {
			return accountLocked(left)
		}
		if id, err = q.RecordLoginAttempt(ctx, sqlcdb.RecordLoginAttemptParams{Email: email}); err != nil {
			return fmt.Errorf("auth: record attempt: %w", err)
		}
		return nil
	})
	return id, err
}
