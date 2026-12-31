package acl

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{{Table: "group_user", Column: "user_id", Fate: personal.Goes}}
}

func (personalData) Export(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) (string, any, error) {
	groups, err := groupNames(ctx, q, id)
	return "groups", groups, err
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	if err := tx.RemoveUserFromAllGroups(ctx, id); err != nil {
		return fmt.Errorf("acl: erase: %w", err)
	}
	return nil
}
