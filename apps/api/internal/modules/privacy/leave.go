package privacy

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// RequestDeletion begins the 30 days of PRV-4 and answers from when on the account is deleted.
// It asks for the password, ends all sessions, and from then on the account is there for nobody
// else (S89): the view present_people leaves it out, and the Guard refuses its tokens. Only
// signing in brings it back (auth.Service.Login).
func (s *Service) RequestDeletion(ctx context.Context, id uuid.UUID, password string) (time.Time, error) {
	shown, err := s.auth.CheckPassword(ctx, id, password)
	if err != nil {
		return time.Time{}, err
	}
	now, err := s.databaseNow(ctx)
	if err != nil {
		return time.Time{}, err
	}
	err = db.InTx(ctx, s.pool, func(tx db.Tx) error {
		// Before the lock on the user, as everywhere.
		if err := s.acl.GuardLastAdmin(ctx, tx.Queries, id); err != nil {
			return err
		}
		if _, err := shown.Lock(ctx, tx.Queries); err != nil {
			return err
		}
		if err := tx.StartUserDeletionGrace(ctx, sqlcdb.StartUserDeletionGraceParams{ID: id, AskedAt: now}); err != nil {
			return fmt.Errorf("privacy: start grace: %w", err)
		}
		if err := s.auth.LeaveTx(ctx, tx.Queries, id); err != nil {
			return err
		}
		return s.post.send(ctx, tx, leaving, id)
	})
	return now.Add(personal.Grace), err
}
