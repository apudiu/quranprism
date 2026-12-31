package user

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "users", Column: "id", Fate: personal.Goes},
		{Table: "users", Column: "email", Fate: personal.Goes},
		{Table: "users", Column: "name", Fate: personal.Goes},
	}
}

func (personalData) Export(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) (string, any, error) {
	row, err := q.GetUserByID(ctx, id)
	if err != nil {
		return "account", nil, fmt.Errorf("user: export: %w", err)
	}
	return "account", struct {
		User
		IsDisabled          bool       `json:"is_disabled"`
		DeletionRequestedAt *time.Time `json:"deletion_requested_at,omitempty"`
	}{*FromRow(row), row.IsDisabled, timeOrNil(row.DeletionRequestedAt)}, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	if err := tx.EraseUser(ctx, id); err != nil {
		return fmt.Errorf("user: erase: %w", err)
	}
	return nil
}
