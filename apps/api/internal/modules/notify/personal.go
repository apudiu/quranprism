package notify

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

type personalData struct{ svc *Service }

func newPersonalData(svc *Service) personalData { return personalData{svc} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "notifications", Column: "recipient_user_id", Fate: personal.Goes},
		{Table: "notifications", Column: "entity_id", Fate: personal.Goes},
		{Table: "notifications", Column: "data", Fate: personal.Goes},
		// In what others have received, the person becomes "a former user".
		{Table: "notifications", Column: "actor_user_id", Fate: personal.Stays},
		{Table: "notifications", Column: "actors", Fate: personal.Stays},
		{Table: "notification_preferences", Column: "user_id", Fate: personal.Goes},
		{Table: "notification_emails", Column: "user_id", Fate: personal.Goes},
		{Table: "notification_unsubscribes", Column: "user_id", Fate: personal.Goes},
	}
}

// Export has what the inbox shows: of others their names and nothing else (PRV-2).
func (p personalData) Export(ctx context.Context, id uuid.UUID) (string, any, error) {
	const name = "notifications"
	rows, err := p.svc.q.ExportNotifications(ctx, id)
	if err != nil {
		return name, nil, fmt.Errorf("notify: export: %w", err)
	}
	same := make([]sqlcdb.ListNotificationsRow, len(rows))
	for i, r := range rows {
		same[i] = sqlcdb.ListNotificationsRow(r)
	}
	received, err := p.svc.withNames(ctx, same)
	if err != nil {
		return name, nil, err
	}
	preferences, err := p.svc.Preferences(ctx, id)
	if err != nil {
		return name, nil, err
	}
	return name, map[string]any{"received": received, "email_preferences": preferences.Items}, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	for _, erase := range []func(context.Context, uuid.UUID) error{
		tx.DeleteNotificationsOfUser, tx.ForgetNotificationActor, tx.DeleteNotificationPreferencesOfUser,
		tx.DeleteNotificationEmailsOfUser, tx.DeleteUnsubscribesOfUser,
	} {
		if err := erase(ctx, id); err != nil {
			return fmt.Errorf("notify: erase: %w", err)
		}
	}
	return nil
}
