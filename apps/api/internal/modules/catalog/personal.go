package catalog

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// personalData: what staff decided about a Source or a text stays, and no longer says who it was.
type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "sources", Column: "decided_by", Fate: personal.Stays},
		{Table: "permission_records", Column: "created_by", Fate: personal.Stays},
		{Table: "permission_records", Column: "withdrawn_by", Fate: personal.Stays},
		{Table: "country_blocks", Column: "created_by", Fate: personal.Stays},
		{Table: "text_versions", Column: "created_by", Fate: personal.Stays},
		{Table: "text_versions", Column: "decided_by", Fate: personal.Stays},
		{Table: "import_checks", Column: "answered_by", Fate: personal.Stays},
		{Table: "surah_comparisons", Column: "compared_by", Fate: personal.Stays},
	}
}

// Export leaves this out: it is about the Sources, as the audit log is about the service.
func (personalData) Export(context.Context, *sqlcdb.Queries, uuid.UUID) (string, any, error) {
	return "catalog", nil, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	for _, forget := range []func(context.Context, uuid.UUID) error{
		tx.ForgetSourceDecider, tx.ForgetPermissionStaff, tx.ForgetBlockCreator,
		tx.ForgetTextStaff, tx.ForgetWhoAnswered, tx.ForgetWhoCompared,
	} {
		if err := forget(ctx, id); err != nil {
			return fmt.Errorf("catalog: erase: %w", err)
		}
	}
	return nil
}
