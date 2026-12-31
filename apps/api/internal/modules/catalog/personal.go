package catalog

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// personalData: what staff decided about a Source stays, and no longer says who it was.
type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "sources", Column: "decided_by", Fate: personal.Stays},
		{Table: "permission_records", Column: "created_by", Fate: personal.Stays},
		{Table: "permission_records", Column: "withdrawn_by", Fate: personal.Stays},
		{Table: "country_blocks", Column: "created_by", Fate: personal.Stays},
	}
}

// Export leaves this out: it is about the Sources, as the audit log is about the service.
func (personalData) Export(context.Context, uuid.UUID) (string, any, error) {
	return "catalog", nil, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	for _, forget := range []func(context.Context, uuid.UUID) error{
		tx.ForgetSourceDecider, tx.ForgetPermissionStaff, tx.ForgetBlockCreator,
	} {
		if err := forget(ctx, id); err != nil {
			return fmt.Errorf("catalog: erase: %w", err)
		}
	}
	return nil
}
