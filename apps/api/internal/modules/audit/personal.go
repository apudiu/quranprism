package audit

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// personalData: the log proves what was done, so its rows stay and name nobody, neither who
// acted nor who was acted on (PRV-8, S76).
type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "audit_log", Column: "actor_user_id", Fate: personal.Stays},
		{Table: "audit_log", Column: "subject_id", Fate: personal.Stays},
		{Table: "audit_log", Column: "changes", Fate: personal.Stays},
	}
}

// Export leaves the log out: it is about the service, and PRV-2 does not name it.
func (personalData) Export(context.Context, *sqlcdb.Queries, uuid.UUID) (string, any, error) {
	return "audit_log", nil, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	for _, forget := range []func(context.Context, uuid.UUID) error{tx.AllowForgettingInAuditLog, tx.ForgetInAuditLog} {
		if err := forget(ctx, id); err != nil {
			return fmt.Errorf("audit: erase: %w", err)
		}
	}
	return nil
}
