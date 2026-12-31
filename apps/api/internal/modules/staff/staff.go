// Package staff is what the modules with operations for staff have in common: how an
// operation reads and writes, how a write gets its row in the audit log, and how a file is
// taken from somebody. It has no rules and no tables of its own.
package staff

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// Change is what the audit log gets to know about a write.
type Change struct {
	Action, Subject string // "source.approve", "source"
	ID              uuid.UUID
	Changes         map[string]any
}

// System is who acts in a job.
var System = audit.Actor{Kind: audit.KindSystem}

// Writer writes what staff change.
type Writer struct {
	Pool  *pgxpool.Pool
	Audit *audit.Service
	// Then runs at the end of each transaction that changed something.
	Then func(ctx context.Context, tx db.Tx) error
	// Refusals says in words what the database refuses, by the names of its constraints.
	Refusals map[string]*httperr.E
}

// Write runs fn in a transaction and logs its change (ADM-12). Without a change from fn,
// nothing happened.
func (w Writer) Write(ctx context.Context, who audit.Actor, fn func(tx db.Tx) (*Change, error)) error {
	err := db.InTx(ctx, w.Pool, func(tx db.Tx) error {
		c, err := fn(tx)
		if err != nil || c == nil {
			return err
		}
		if err := w.Audit.RecordTx(ctx, tx.Queries, audit.Params{
			Actor: who, Action: c.Action, SubjectType: c.Subject, SubjectID: &c.ID, Changes: c.Changes,
		}); err != nil {
			return err
		}
		return w.Then(ctx, tx)
	})
	if e := w.Refusals[db.BrokenConstraint(err)]; e != nil {
		return e
	}
	return err
}

// StateConflict is the answer to what cannot be done in the state that something is in.
func StateConflict(what, state string) *httperr.E {
	return httperr.New(409, "wrong_state", fmt.Sprintf("this cannot be done to %s that is %s", what, state))
}
