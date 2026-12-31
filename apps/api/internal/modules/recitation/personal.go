package recitation

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// personalData: what staff did about a recording stays, and no longer says who it was.
type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "audio_uploads", Column: "created_by", Fate: personal.Stays},
		{Table: "voice_confirmations", Column: "created_by", Fate: personal.Stays},
		{Table: "voice_confirmations", Column: "withdrawn_by", Fate: personal.Stays},
		{Table: "listening_checks", Column: "created_by", Fate: personal.Stays},
		{Table: "listening_checks", Column: "withdrawn_by", Fate: personal.Stays},
		{Table: "audio_clearings", Column: "created_by", Fate: personal.Stays},
		{Table: "audio_checks", Column: "created_by", Fate: personal.Stays},
		{Table: "reciter_surahs", Column: "decided_by", Fate: personal.Stays},
		{Table: "audio_openings", Column: "user_id", Fate: personal.Goes},
	}
}

// Export leaves this out: it is about the Reciters, as the audit log is about the service.
func (personalData) Export(context.Context, uuid.UUID) (string, any, error) {
	return "recitation", nil, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	for _, forget := range []func(context.Context, uuid.UUID) error{tx.ForgetUploader, tx.ForgetConfirmationStaff, tx.ForgetListeningStaff,
		tx.ForgetWhoCleared, tx.ForgetWhoChecked, tx.ForgetWhoPublished, tx.ForgetWhoOpened} {
		if err := forget(ctx, id); err != nil {
			return fmt.Errorf("recitation: erase: %w", err)
		}
	}
	return nil
}
