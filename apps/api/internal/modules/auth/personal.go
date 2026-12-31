package auth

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
	return []personal.Place{
		{Table: "refresh_sessions", Column: "user_id", Fate: personal.Goes},
		{Table: "consents", Column: "user_id", Fate: personal.Goes},
		{Table: "email_verification_tokens", Column: "user_id", Fate: personal.Goes},
		{Table: "password_reset_tokens", Column: "user_id", Fate: personal.Goes},
		{Table: "email_changes", Column: "user_id", Fate: personal.Goes},
		{Table: "email_changes", Column: "new_email", Fate: personal.Goes},
		{Table: "login_attempts", Column: "user_id", Fate: personal.Goes},
		{Table: "login_attempts", Column: "email", Fate: personal.Goes},
	}
}

func (personalData) Export(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) (string, any, error) {
	const name = "sign_in"
	consents, err := q.ListConsentsOfUser(ctx, id)
	if err != nil {
		return name, nil, fmt.Errorf("auth: export consents: %w", err)
	}
	sessions, err := q.ListSessionsOfUser(ctx, id)
	if err != nil {
		return name, nil, fmt.Errorf("auth: export sessions: %w", err)
	}
	attempts, err := q.ListLoginAttemptsOfUser(ctx, id)
	if err != nil {
		return name, nil, fmt.Errorf("auth: export attempts: %w", err)
	}
	pending, err := q.GetPendingEmailChange(ctx, id)
	if err != nil && !db.IsNoRows(err) {
		return name, nil, fmt.Errorf("auth: export new address: %w", err)
	}
	return name, map[string]any{
		"consents": consents, "sessions": sessions, "attempts": attempts, "pending_email": pending,
	}, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	for _, erase := range []func(context.Context, uuid.UUID) error{
		tx.DeleteSessionsOfUser, tx.DeleteConsentsOfUser, tx.DeleteEmailVerificationTokens,
		tx.DeletePasswordResetTokens, tx.DeleteEmailChange, tx.DeleteLoginAttemptsOfUser,
	} {
		if err := erase(ctx, id); err != nil {
			return fmt.Errorf("auth: erase: %w", err)
		}
	}
	return nil
}
