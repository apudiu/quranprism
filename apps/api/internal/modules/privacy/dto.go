package privacy

import (
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

// DataExport is how far the copy of somebody's data is (PRV-1).
type DataExport struct {
	State       string          `json:"state" enum:"none,preparing,ready,failed,expired" doc:"Of the last copy that was asked for. none: there was none within 30 days."`
	RequestedAt *time.Time      `json:"requested_at,omitempty"`
	File        *DataExportFile `json:"file,omitempty" doc:"What can be fetched now. It may be from an earlier time than the last one that was asked for, while that is being made or when it failed."`
	CanAsk      bool            `json:"can_ask" doc:"Whether a new copy can be asked for now."`
	NextAt      *time.Time      `json:"next_at,omitempty" doc:"From when on, if it is only a matter of time: one in 24 hours."`
}

// DataExportFile is a copy that is ready.
type DataExportFile struct {
	ReadyAt   time.Time `json:"ready_at" doc:"It holds what there was at that time."`
	ExpiresAt time.Time `json:"expires_at" doc:"Then it is deleted."`
	Bytes     int64     `json:"bytes"`
}

// DataExportLink is where the browser gets the file.
type DataExportLink struct {
	URL       string    `json:"url" doc:"Opens the file for whoever has it, so it belongs into no log and no mail."`
	ExpiresAt time.Time `json:"expires_at" doc:"Five minutes from now. Ask for a new one each time."`
}

// AccountDeletionRequest is the body of POST /v1/me/deletion.
type AccountDeletionRequest struct {
	CurrentPassword string `json:"current_password"`
}

// AccountDeletion says when.
type AccountDeletion struct {
	DeletedFrom time.Time `json:"deleted_from" doc:"The account is deleted on this day or the one after it. Signing in before that keeps it."`
	GraceDays   int       `json:"grace_days"`
}

func timeOrNil(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}
