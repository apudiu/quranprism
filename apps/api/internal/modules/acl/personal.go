package acl

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

type personalData struct{ svc *Service }

func newPersonalData(svc *Service) personalData { return personalData{svc} }

func (personalData) Places() []personal.Place {
	return []personal.Place{{Table: "group_user", Column: "user_id", Fate: personal.Goes}}
}

func (p personalData) Export(ctx context.Context, id uuid.UUID) (string, any, error) {
	groups, err := p.svc.ListGroupsForUser(ctx, id)
	return "groups", groups, err
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	if err := tx.RemoveUserFromAllGroups(ctx, id); err != nil {
		return fmt.Errorf("acl: erase: %w", err)
	}
	return nil
}
