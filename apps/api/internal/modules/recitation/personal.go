package recitation

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// personalData: what staff did about a recording stays and counts, and no longer says who it was
// (S92).
type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "audio_uploads", Column: "created_by", Fate: personal.Stays},
		{Table: "voice_confirmations", Column: "confirmed_by", Fate: personal.Stays},
		{Table: "voice_confirmations", Column: "created_by", Fate: personal.Stays},
		{Table: "voice_confirmations", Column: "withdrawn_by", Fate: personal.Stays},
		{Table: "listening_checks", Column: "listened_by", Fate: personal.Stays},
		{Table: "listening_checks", Column: "created_by", Fate: personal.Stays},
		{Table: "listening_checks", Column: "withdrawn_by", Fate: personal.Stays},
	}
}

// Export leaves this out: it is about the Reciters, as the audit log is about the service.
func (personalData) Export(context.Context, *sqlcdb.Queries, uuid.UUID) (string, any, error) {
	return "recitation", nil, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	if err := forgetName(ctx, tx, id); err != nil {
		return fmt.Errorf("recitation: erase the name: %w", err)
	}
	for _, forget := range []func(context.Context, uuid.UUID) error{tx.ForgetUploader, tx.ForgetConfirmationStaff, tx.ForgetListeningStaff} {
		if err := forget(ctx, id); err != nil {
			return fmt.Errorf("recitation: erase: %w", err)
		}
	}
	return nil
}

// forgetName finds the name as names.go compares them. It is only looked for when somebody was
// staff: a listener of the same name takes nothing away from one of ours.
func forgetName(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	if was, err := tx.WasStaff(ctx, id); err != nil || !was {
		return err
	}
	account, err := tx.GetUserByID(ctx, id)
	if db.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	names, err := tx.ListNamesOfWhoChecked(ctx)
	if err != nil {
		return err
	}
	names = slices.DeleteFunc(names, func(name string) bool { return !sameName(name, account.Name) })
	if err := tx.ForgetNameInListeningChecks(ctx, sqlcdb.ForgetNameInListeningChecksParams{UserID: id, Names: names}); err != nil {
		return err
	}
	if err := tx.ForgetNameInVoiceConfirmations(ctx, names); err != nil {
		return err
	}
	return tx.ForgetNameInAuditLog(ctx, sqlcdb.ForgetNameInAuditLogParams{UserID: id, Names: names})
}
