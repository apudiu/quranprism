package audit

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// personalData: the log proves what was done, so its rows stay and name nobody (PRV-8). What
// a row is about (subject_id) is an id that leads to nobody any more.
type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{{Table: "audit_log", Column: "actor_user_id", Fate: personal.Stays}}
}

// Export leaves the log out: it is about the service, and PRV-2 does not name it.
func (personalData) Export(context.Context, uuid.UUID) (string, any, error) {
	return "audit_log", nil, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	if err := tx.ForgetAuditActor(ctx, id); err != nil {
		return fmt.Errorf("audit: erase: %w", err)
	}
	return nil
}
