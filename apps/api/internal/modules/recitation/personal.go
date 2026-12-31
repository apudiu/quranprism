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
		{Table: "audio_clearings", Column: "created_by", Fate: personal.Stays},
		{Table: "audio_checks", Column: "created_by", Fate: personal.Stays},
		{Table: "reciter_surahs", Column: "decided_by", Fate: personal.Stays},
		{Table: "audio_openings", Column: "user_id", Fate: personal.Goes},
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
	for _, forget := range []func(context.Context, uuid.UUID) error{tx.ForgetUploader, tx.ForgetConfirmationStaff, tx.ForgetListeningStaff,
		tx.ForgetWhoCleared, tx.ForgetWhoChecked, tx.ForgetWhoPublished, tx.ForgetWhoOpened} {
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
	others, err := tx.ListOtherStaff(ctx, id)
	if err != nil {
		return err
	}
	rows, err := tx.ListNamesOfWhoChecked(ctx)
	if err != nil {
		return err
	}
	places := map[string][]uuid.UUID{}
	for _, r := range rows {
		if isNameOf(account, others, r) {
			places[r.Place] = append(places[r.Place], r.ID)
		}
	}
	if err := tx.ForgetNameInListeningChecks(ctx, places["listening_checks"]); err != nil {
		return err
	}
	if err := tx.ForgetNameInVoiceConfirmations(ctx, places["voice_confirmations"]); err != nil {
		return err
	}
	return tx.ForgetNameInAuditLog(ctx, sqlcdb.ForgetNameInAuditLogParams{UserID: id, Ids: places["audit_log"]})
}

// isNameOf says whether this name goes with the account. It stays when it belongs to somebody of
// ours who is still there: a namesake who wrote it down, or a colleague who listened while this
// one wrote it down.
func isNameOf(account sqlcdb.User, others []sqlcdb.ListOtherStaffRow, r sqlcdb.ListNamesOfWhoCheckedRow) bool {
	own := r.WrittenBy.Valid && r.WrittenBy.Bytes == account.ID
	if sameName(r.Name, account.Name) {
		return own || !slices.ContainsFunc(others, func(o sqlcdb.ListOtherStaffRow) bool {
			return r.WrittenBy.Valid && r.WrittenBy.Bytes == o.ID && sameName(r.Name, o.Name)
		})
	}
	// Whoever writes a check down is the one who listened, by whatever form of their name.
	return own && r.IsCheck && !slices.ContainsFunc(others, func(o sqlcdb.ListOtherStaffRow) bool { return sameName(r.Name, o.Name) })
}
