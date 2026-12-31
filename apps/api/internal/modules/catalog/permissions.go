package catalog

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
)

// CreatePermissionRecordRequest writes down what a Source allows (SRC-4). Everything that
// makes a permission wide has to be said: nothing is worldwide, or for the whole Source, or
// without an end, because a field was forgotten.
type CreatePermissionRecordRequest struct {
	FollowsID             *uuid.UUID  `json:"follows_id,omitempty" format:"uuid" doc:"The record that this one changes or renews. That one ends on the day before this one begins, and does not come back."`
	Uses                  []string    `json:"uses" minItems:"1" uniqueItems:"true" enum:"text_display,recording,audio_hosting,audio_streaming,storage"`
	WholeSource           bool        `json:"whole_source" doc:"For everything of this Source, also what comes later. Else edition_ids and reciter_ids say for what."`
	EditionIDs            []uuid.UUID `json:"edition_ids,omitempty" maxItems:"100" uniqueItems:"true"`
	ReciterIDs            []uuid.UUID `json:"reciter_ids,omitempty" maxItems:"100" uniqueItems:"true" doc:"Whose recordings it is for. For their audio only: the text needs its Edition here."`
	Worldwide             bool        `json:"worldwide" doc:"Else countries says where."`
	Countries             []string    `json:"countries,omitempty" uniqueItems:"true" doc:"ISO 3166-1, in capital letters."`
	ValidFrom             string      `json:"valid_from" format:"date" doc:"The first day. All days are those of UTC."`
	ValidUntil            *string     `json:"valid_until" format:"date" doc:"The last day, which still counts as a whole. Null when the permission has no end."`
	Credit                string      `json:"credit" maxLength:"2000" doc:"The wording that the publisher asks for."`
	UpdateDuties          string      `json:"update_duties,omitempty" maxLength:"2000" doc:"What we promised to do when the publisher changes something."`
	OnlyWhileTextIsLatest bool        `json:"only_while_text_is_latest" doc:"The publisher forbids keeping an older text: what was read from one is offered only while its words and notes are those of the newest."`
	Document              string      `json:"document" maxLength:"80" doc:"The permission itself, as upload-permission-document called it."`
	DocumentName          string      `json:"document_name" maxLength:"200" example:"Letter of 2026-12-01.pdf"`
}

// PermissionEnding is a use that ends, and for what.
type PermissionEnding struct {
	Use       string     `json:"use" enum:"text_display,recording,audio_hosting,audio_streaming,storage"`
	EditionID *uuid.UUID `json:"edition_id" format:"uuid" doc:"Null together with reciter_id: for the Source as a whole."`
	ReciterID *uuid.UUID `json:"reciter_id" format:"uuid"`
	Countries []string   `json:"countries" doc:"Empty: in the whole world."`
}

// PermissionRecordView is a permission as staff see it.
type PermissionRecordView struct {
	ID                    uuid.UUID          `json:"id" format:"uuid"`
	SourceID              uuid.UUID          `json:"source_id" format:"uuid"`
	SourceSlug            string             `json:"source_slug"`
	FollowsID             *uuid.UUID         `json:"follows_id" format:"uuid"`
	FollowedByID          *uuid.UUID         `json:"followed_by_id" format:"uuid"`
	Uses                  []string           `json:"uses" enum:"text_display,recording,audio_hosting,audio_streaming,storage"`
	WholeSource           bool               `json:"whole_source"`
	EditionIDs            []uuid.UUID        `json:"edition_ids"`
	ReciterIDs            []uuid.UUID        `json:"reciter_ids"`
	Worldwide             bool               `json:"worldwide"`
	Countries             []string           `json:"countries"`
	ValidFrom             string             `json:"valid_from" format:"date"`
	ValidUntil            *string            `json:"valid_until" format:"date"`
	Status                string             `json:"status" enum:"in_force,not_yet,ended,replaced,withdrawn" doc:"Today, in UTC. Only what is in force allows anything."`
	DaysLeft              *int32             `json:"days_left" doc:"Until its last day. Null when nothing ends with it: it has no end, it does not hold any more, or other records allow all of it from the next day on."`
	Ending                []PermissionEnding `json:"ending" doc:"What nothing allows any more after its last day."`
	Credit                string             `json:"credit"`
	UpdateDuties          string             `json:"update_duties"`
	OnlyWhileTextIsLatest bool               `json:"only_while_text_is_latest"`
	DocumentName          string             `json:"document_name"`
	DocumentType          string             `json:"document_type"`
	DocumentBytes         int64              `json:"document_bytes"`
	DocumentSHA256        string             `json:"document_sha256"`
	CreatedBy             *uuid.UUID         `json:"created_by" format:"uuid"`
	CreatedByName         *string            `json:"created_by_name"`
	CreatedAt             time.Time          `json:"created_at"`
	WithdrawnAt           *time.Time         `json:"withdrawn_at"`
	WithdrawnReason       string             `json:"withdrawn_reason"`
	WithdrawnBy           *uuid.UUID         `json:"withdrawn_by" format:"uuid"`
	WithdrawnByName       *string            `json:"withdrawn_by_name"`
}

func permissionRecordView(r sqlcdb.ListPermissionRecordsRow) PermissionRecordView {
	p := r.PermissionRecordList
	ending := []PermissionEnding{}
	_ = json.Unmarshal(p.Ending, &ending) // the view made it, and a test reads it
	return PermissionRecordView{
		ID: p.ID, SourceID: p.SourceID, SourceSlug: r.SourceSlug, FollowsID: staff.IDOrNil(p.FollowsID), FollowedByID: staff.IDOrNil(p.FollowedByID),
		Uses: p.Uses, WholeSource: p.WholeSource, EditionIDs: p.EditionIds, ReciterIDs: p.ReciterIds, Worldwide: p.Worldwide, Countries: p.Countries,
		ValidFrom: p.ValidFrom.Time.Format(time.DateOnly), ValidUntil: staff.DayOrNil(p.ValidUntil), Status: p.Status, DaysLeft: p.DaysLeft, Ending: ending,
		Credit: p.Credit, UpdateDuties: p.UpdateDuties, OnlyWhileTextIsLatest: p.OnlyWhileTextIsLatest,
		DocumentName: p.DocumentName, DocumentType: p.DocumentType, DocumentBytes: p.DocumentBytes, DocumentSHA256: p.DocumentSha256,
		CreatedBy: staff.IDOrNil(p.CreatedBy), CreatedByName: r.CreatedByName, CreatedAt: p.CreatedAt,
		WithdrawnAt: staff.TimeOrNil(p.WithdrawnAt), WithdrawnReason: p.WithdrawnReason, WithdrawnBy: staff.IDOrNil(p.WithdrawnBy), WithdrawnByName: r.WithdrawnByName,
	}
}

// PermissionRecordFilter narrows the list.
type PermissionRecordFilter struct {
	SourceID     param.ID `query:"source_id" format:"uuid"`
	EditionID    param.ID `query:"edition_id" format:"uuid" doc:"Those that name this Edition, or are for its whole Source."`
	ReciterID    param.ID `query:"reciter_id" format:"uuid" doc:"The same for a Reciter."`
	Status       string   `query:"status" enum:"in_force,not_yet,ended,replaced,withdrawn"`
	EndingWithin int32    `query:"ending_within" minimum:"0" maximum:"3650" doc:"Those with which something ends within so many days. 0 for all."`
}

// PermissionRecords lists them, the one that ends first at the top.
func (s *Service) PermissionRecords(ctx context.Context, page pagination.Query, f PermissionRecordFilter) ([]PermissionRecordView, int64, error) {
	p := sqlcdb.ListPermissionRecordsParams{
		SourceID: staff.OrNull(f.SourceID.Ptr()), EditionID: staff.OrNull(f.EditionID.Ptr()), ReciterID: staff.OrNull(f.ReciterID.Ptr()), Status: staff.TextOrNil(f.Status),
		PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	}
	if f.EndingWithin > 0 {
		p.EndingWithin = &f.EndingWithin
	}
	rows, err := s.q.ListPermissionRecords(ctx, p)
	items, total := staff.Viewed(rows, permissionRecordView, func(r sqlcdb.ListPermissionRecordsRow) int64 { return r.Total })
	return items, total, err
}

// PermissionRecord is one of them.
func (s *Service) PermissionRecord(ctx context.Context, id uuid.UUID) (PermissionRecordView, error) {
	rows, err := s.q.ListPermissionRecords(ctx, sqlcdb.ListPermissionRecordsParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errRecordNotFound)
	if err != nil {
		return PermissionRecordView{}, err
	}
	return permissionRecordView(row), nil
}

// CreatePermissionRecord writes a record and its scope at once. Neither changes afterwards.
func (s *Service) CreatePermissionRecord(ctx context.Context, who audit.Actor, source uuid.UUID, req CreatePermissionRecordRequest) (PermissionRecordView, error) {
	// The same id has several spellings, and could stand there twice.
	for _, ids := range []*[]uuid.UUID{&req.EditionIDs, &req.ReciterIDs} {
		slices.SortFunc(*ids, func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
		*ids = slices.Compact(*ids)
	}
	if req.WholeSource != (len(req.EditionIDs)+len(req.ReciterIDs) == 0) {
		return PermissionRecordView{}, httperr.Invalid("edition_ids", "either whole_source is true, or the Editions and Reciters are named")
	}
	p := sqlcdb.CreatePermissionRecordParams{
		SourceID: source, FollowsID: staff.OrNull(req.FollowsID), Uses: slices.Sorted(slices.Values(req.Uses)), WholeSource: req.WholeSource,
		Worldwide: req.Worldwide, Countries: slices.Sorted(slices.Values(req.Countries)),
		OnlyWhileTextIsLatest: req.OnlyWhileTextIsLatest, CreatedBy: staff.ActorID(who),
	}
	if p.Countries == nil {
		p.Countries = []string{}
	}
	staff.Put(&p.Credit, &req.Credit)
	staff.Put(&p.UpdateDuties, &req.UpdateDuties)
	p.DocumentName = staff.FileName(req.DocumentName)
	var err error
	if p.ValidFrom, err = staff.DayOf("valid_from", req.ValidFrom); err != nil {
		return PermissionRecordView{}, err
	}
	if req.ValidUntil != nil {
		if p.ValidUntil, err = staff.DayOf("valid_until", *req.ValidUntil); err != nil {
			return PermissionRecordView{}, err
		}
	}
	if _, err := s.Source(ctx, source); err != nil {
		return PermissionRecordView{}, err
	}
	doc, err := s.Document(ctx, source, req.Document)
	if err != nil {
		return PermissionRecordView{}, err
	}
	p.DocumentKey, p.DocumentType, p.DocumentBytes, p.DocumentSha256 = doc.Key, doc.ContentType, doc.Size, doc.SHA256

	var id uuid.UUID
	err = s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		if err := openSource(ctx, tx, source, errSourceNotFound); err != nil {
			return nil, err
		}
		row, err := tx.CreatePermissionRecord(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		c, err := staff.Changed("permission_record.create", "permission_record", id, nil, row)
		if err != nil || req.WholeSource {
			return c, err
		}
		if len(req.EditionIDs) > 0 {
			c.Changes["edition_ids"] = map[string]any{"from": nil, "to": req.EditionIDs}
			if err := tx.AddEditionsToScope(ctx, sqlcdb.AddEditionsToScopeParams{RecordID: id, SourceID: source, EditionIds: req.EditionIDs}); err != nil {
				return nil, err
			}
		}
		if len(req.ReciterIDs) > 0 {
			c.Changes["reciter_ids"] = map[string]any{"from": nil, "to": req.ReciterIDs}
			if err := tx.AddRecitersToScope(ctx, sqlcdb.AddRecitersToScopeParams{RecordID: id, SourceID: source, ReciterIds: req.ReciterIDs}); err != nil {
				return nil, err
			}
		}
		return c, nil
	})
	if err != nil {
		return PermissionRecordView{}, err
	}
	return s.PermissionRecord(ctx, id)
}

// WithdrawPermissionRecord ends a permission at once and for good (SRC-10). One that ends
// on a later day is followed by a record that says so.
func (s *Service) WithdrawPermissionRecord(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) (PermissionRecordView, error) {
	p := sqlcdb.WithdrawPermissionRecordParams{ID: id, WithdrawnBy: staff.ActorID(who)}
	staff.Put(&p.Reason, &reason)
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		before, err := tx.GetPermissionRecord(ctx, id)
		if before, err = staff.Held(before, err, errRecordNotFound); err != nil {
			return nil, err
		}
		if _, err := tx.LockSource(ctx, before.SourceID); err != nil {
			return nil, fmt.Errorf("catalog: lock source: %w", err)
		}
		after, err := tx.WithdrawPermissionRecord(ctx, p)
		if after, err = staff.Held(after, err, errWithdrawn); err != nil {
			return nil, err
		}
		return staff.Changed("permission_record.withdraw", "permission_record", id, before, after)
	})
	if err != nil {
		return PermissionRecordView{}, err
	}
	return s.PermissionRecord(ctx, id)
}
