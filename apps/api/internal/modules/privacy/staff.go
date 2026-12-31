package privacy

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// For people who cannot sign in and ask by mail: the account is disabled, or the mailbox is
// lost (S91). Staff do it on the command line, and docs/RUNNING.md says how they make sure who
// is asking.

var errNoReason = errors.New("a reason is needed: which request it is, without the name of the person")

// Person is the account that a command is about, for staff to compare.
func (s *Service) Person(ctx context.Context, id uuid.UUID) (sqlcdb.User, error) {
	u, err := s.q.GetUserByID(ctx, id)
	if db.IsNoRows(err) {
		return u, errNoSuchPerson
	}
	if err != nil {
		return u, fmt.Errorf("privacy: find person: %w", err)
	}
	return u, nil
}

// ExportFor writes the copy of somebody's data for staff to hand over. The log has it before the
// first byte is written.
func (s *Service) ExportFor(ctx context.Context, who audit.Actor, id uuid.UUID, reason string, to io.Writer) error {
	if strings.TrimSpace(reason) == "" {
		return errNoReason
	}
	err := db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		if there, err := q.LockPeople(ctx, []uuid.UUID{id}); err != nil {
			return fmt.Errorf("privacy: lock person: %w", err)
		} else if len(there) == 0 {
			return errNoSuchPerson
		}
		return s.audit.RecordTx(ctx, q, audit.Params{
			Actor: who, Action: "user.export", SubjectType: "user", SubjectID: &id, Changes: map[string]any{"reason": reason},
		})
	})
	if err != nil {
		return err
	}
	return s.writeArchive(ctx, id, to)
}

// EraseNow erases somebody without the 30 days: those are for changing one's mind by signing in,
// which this person cannot. A job removes what lies outside of the database.
func (s *Service) EraseNow(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) error {
	if strings.TrimSpace(reason) == "" {
		return errNoReason
	}
	done, err := s.erase(ctx, id, erasing{
		first: func(ctx context.Context, q *sqlcdb.Queries) error { return s.acl.GuardLastAdmin(ctx, q, id) },
		meant: func(sqlcdb.User) bool { return true },
		by:    who, reason: reason,
	})
	if err == nil && !done {
		return errNoSuchPerson
	}
	return err
}
