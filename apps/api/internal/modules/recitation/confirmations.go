package recitation

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// That a human read it (SRC-6, CMP-2). The letter is uploaded and kept as every other of a
// Source; only the samples of our own raw takes are stored here.

const maxTake = 50 << 20

var takeName = regexp.MustCompile(`^[0-9a-f]{64}\.(wav|flac|mp3)$`)

func takeKey(reciter uuid.UUID, name string) string { return catalog.RawTakes(reciter) + name }

// RawTake names an uploaded sample for the confirmation that is written next.
type RawTake struct {
	Take        string `json:"take" doc:"What the confirmation has to say in its field takes."`
	ContentType string `json:"content_type" example:"audio/wav"`
	Bytes       int64  `json:"bytes"`
}

// ReceiveTake stores a sample of the raw takes of what was recorded for us.
func (s *Service) ReceiveTake(ctx context.Context, reciter uuid.UUID, body io.Reader) (RawTake, error) {
	r, err := s.q.GetReciter(ctx, reciter)
	if r, err = staff.Held(r, err, errReciterNotFound); err != nil {
		return RawTake{}, err
	}
	if !r.Commissioned {
		return RawTake{}, errNotRecorded
	}
	f, err := staff.Receive(body, maxTake, errTakeTooLarge)
	if err != nil {
		return RawTake{}, err
	}
	defer func() { _ = f.Close() }()
	ending, contentType, err := takeKind(f.Path())
	if err != nil {
		return RawTake{}, err
	}
	out := RawTake{Take: f.SHA256 + ending, ContentType: contentType, Bytes: f.Size}
	err = db.InTx(ctx, s.pool, func(tx db.Tx) error {
		if _, err := lockReciter(ctx, tx, reciter, catalog.SourcesToTakeFrom); err != nil {
			return err
		}
		return staff.StoreError(s.files.Put(ctx, storage.Private, takeKey(reciter, out.Take), f, storage.PutOptions{ContentType: contentType}))
	})
	return out, err
}

func takeKind(file string) (ending, contentType string, err error) {
	f, err := os.Open(file) //nolint:gosec // a name of ours
	if err != nil {
		return "", "", err
	}
	defer func() { _ = f.Close() }()
	begin := make([]byte, 12)
	if _, err := io.ReadFull(f, begin); err != nil {
		return "", "", errTakeUnusable
	}
	switch {
	case bytes.HasPrefix(begin, []byte("RIFF")) && bytes.HasSuffix(begin, []byte("WAVE")):
		return ".wav", "audio/wav", nil
	case bytes.HasPrefix(begin, []byte("fLaC")):
		return ".flac", "audio/flac", nil
	}
	if _, err := media.Look(file); err != nil {
		if _, no := errors.AsType[*media.Refusal](err); no {
			return "", "", errTakeUnusable
		}
		return "", "", err
	}
	return ".mp3", "audio/mpeg", nil
}

// CreateVoiceConfirmationRequest writes down that the voice is human.
type CreateVoiceConfirmationRequest struct {
	ConfirmedBy  string   `json:"confirmed_by" maxLength:"200" doc:"Who confirmed it for the publisher, by name. For what was recorded for us: the narrator, who signed, by the name of the Reciter. Whoever stands here cannot be the one who listened."`
	ConfirmedOn  string   `json:"confirmed_on" format:"date"`
	Document     string   `json:"document" maxLength:"80" doc:"The letter, or the statement that the narrator signed, as upload-permission-document called it for the Source of this Reciter."`
	DocumentName string   `json:"document_name" maxLength:"200" example:"Letter of 2026-12-01.pdf"`
	Takes        []string `json:"takes,omitempty" maxItems:"20" uniqueItems:"true" doc:"Samples of the raw takes, as upload-raw-take called them. Needed for what was recorded for us, and for nothing else."`
}

// VoiceConfirmationView is one as staff see it.
type VoiceConfirmationView struct {
	ID              uuid.UUID  `json:"id" format:"uuid"`
	ReciterID       uuid.UUID  `json:"reciter_id" format:"uuid"`
	Commissioned    bool       `json:"commissioned"`
	ConfirmedBy     string     `json:"confirmed_by" doc:"A dash if it was a member of staff whose account was erased. The confirmation still counts."`
	ConfirmedOn     string     `json:"confirmed_on" format:"date"`
	DocumentName    string     `json:"document_name"`
	DocumentType    string     `json:"document_type"`
	DocumentBytes   int64      `json:"document_bytes"`
	DocumentSHA256  string     `json:"document_sha256"`
	Takes           []string   `json:"takes"`
	CreatedBy       *uuid.UUID `json:"created_by" format:"uuid"`
	CreatedByName   *string    `json:"created_by_name"`
	CreatedAt       time.Time  `json:"created_at"`
	WithdrawnAt     *time.Time `json:"withdrawn_at"`
	WithdrawnReason string     `json:"withdrawn_reason"`
	WithdrawnBy     *uuid.UUID `json:"withdrawn_by" format:"uuid"`
	WithdrawnByName *string    `json:"withdrawn_by_name"`
}

func voiceConfirmationView(row sqlcdb.ListVoiceConfirmationsRow) VoiceConfirmationView {
	v := row.VoiceConfirmation
	takes := make([]string, len(v.TakeKeys))
	for i, key := range v.TakeKeys {
		takes[i] = path.Base(key)
	}
	return VoiceConfirmationView{
		ID: v.ID, ReciterID: v.ReciterID, Commissioned: v.Commissioned, ConfirmedBy: v.ConfirmedBy, ConfirmedOn: v.ConfirmedOn.Time.Format(time.DateOnly),
		DocumentName: v.DocumentName, DocumentType: v.DocumentType, DocumentBytes: v.DocumentBytes, DocumentSHA256: v.DocumentSha256, Takes: takes,
		CreatedBy: staff.IDOrNil(v.CreatedBy), CreatedByName: row.CreatedByName, CreatedAt: v.CreatedAt,
		WithdrawnAt: staff.TimeOrNil(v.WithdrawnAt), WithdrawnReason: v.WithdrawnReason, WithdrawnBy: staff.IDOrNil(v.WithdrawnBy), WithdrawnByName: row.WithdrawnByName,
	}
}

// VoiceConfirmations lists those of a Reciter, the ones that hold first.
func (s *Service) VoiceConfirmations(ctx context.Context, reciter uuid.UUID, page pagination.Query) ([]VoiceConfirmationView, int64, error) {
	if _, err := s.Reciter(ctx, reciter); err != nil {
		return nil, 0, err
	}
	rows, err := s.q.ListVoiceConfirmations(ctx, sqlcdb.ListVoiceConfirmationsParams{ReciterID: staff.Given(reciter), PageLimit: int32(page.Limit), PageOffset: int32(page.Offset)})
	items, total := staff.Viewed(rows, voiceConfirmationView, func(r sqlcdb.ListVoiceConfirmationsRow) int64 { return r.Total })
	return items, total, err
}

func (s *Service) voiceConfirmation(ctx context.Context, id uuid.UUID) (VoiceConfirmationView, error) {
	rows, err := s.q.ListVoiceConfirmations(ctx, sqlcdb.ListVoiceConfirmationsParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errConfirmationNotFound)
	if err != nil {
		return VoiceConfirmationView{}, err
	}
	return voiceConfirmationView(row), nil
}

// ConfirmVoice adds a confirmation. One is never changed: a wrong one is withdrawn.
func (s *Service) ConfirmVoice(ctx context.Context, who audit.Actor, reciter uuid.UUID, req CreateVoiceConfirmationRequest) (VoiceConfirmationView, error) {
	r, err := s.q.GetReciter(ctx, reciter)
	if r, err = staff.Held(r, err, errReciterNotFound); err != nil {
		return VoiceConfirmationView{}, err
	}
	p := sqlcdb.CreateVoiceConfirmationParams{
		ReciterID: reciter, Commissioned: r.Commissioned, DocumentName: staff.FileName(req.DocumentName), TakeKeys: []string{}, CreatedBy: staff.ActorID(who),
	}
	staff.Put(&p.ConfirmedBy, &req.ConfirmedBy)
	if p.ConfirmedOn, err = pastDay("confirmed_on", req.ConfirmedOn, 2000); err != nil {
		return VoiceConfirmationView{}, err
	}
	if !signs(r, p.ConfirmedBy) {
		return VoiceConfirmationView{}, errSignedByAnother
	}
	doc, err := s.catalog.Document(ctx, r.SourceID, req.Document)
	if err != nil {
		return VoiceConfirmationView{}, err
	}
	p.DocumentKey, p.DocumentType, p.DocumentBytes, p.DocumentSha256 = doc.Key, doc.ContentType, doc.Size, doc.SHA256
	for _, name := range slices.Sorted(slices.Values(req.Takes)) {
		if !takeName.MatchString(name) {
			return VoiceConfirmationView{}, errTakeMissing
		}
		key := takeKey(reciter, name) // the Reciter is part of it, so nobody takes those of another
		p.TakeKeys = append(p.TakeKeys, key)
	}
	var id uuid.UUID
	err = s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		now, err := lockReciter(ctx, tx, reciter, catalog.OpenSources)
		if err != nil {
			return nil, err
		}
		if !signs(now, p.ConfirmedBy) { // renamed since
			return nil, errSignedByAnother
		}
		// Under the lock, or TidyUp could take a sample between the look and the row.
		for _, key := range p.TakeKeys {
			if _, err := s.files.Head(ctx, storage.Private, key); errors.Is(err, storage.ErrNotFound) {
				return nil, errTakeMissing
			} else if err != nil {
				return nil, staff.StoreError(err)
			}
		}
		row, err := tx.CreateVoiceConfirmation(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		c, err := staff.Changed("voice_confirmation.create", "voice_confirmation", id, nil, row)
		if err != nil {
			return nil, err
		}
		n, fell, err := endOwnChecks(ctx, tx, now)
		c.Changes["listening_checks_ended"], c.Changes["surahs_withdrawn"] = n, fell
		return c, err
	})
	if err != nil {
		return VoiceConfirmationView{}, err
	}
	return s.voiceConfirmation(ctx, id)
}

// WithdrawVoiceConfirmation ends one for good. It stays, with its letter.
func (s *Service) WithdrawVoiceConfirmation(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) (VoiceConfirmationView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		before, err := tx.GetVoiceConfirmation(ctx, id)
		if before, err = staff.Held(before, err, errConfirmationNotFound); err != nil {
			return nil, err
		}
		if _, err := lockReciter(ctx, tx, before.ReciterID, catalog.OpenSources); err != nil {
			return nil, err
		}
		after, err := tx.WithdrawVoiceConfirmation(ctx, sqlcdb.WithdrawVoiceConfirmationParams{ID: id, Reason: strings.TrimSpace(reason), WithdrawnBy: staff.ActorID(who)})
		if after, err = staff.Held(after, err, errWithdrawn); err != nil {
			return nil, err
		}
		return staff.Changed("voice_confirmation.withdraw", "voice_confirmation", id, before, after)
	})
	if err != nil {
		return VoiceConfirmationView{}, err
	}
	return s.voiceConfirmation(ctx, id)
}

// VoiceEvidence are the addresses of what a confirmation rests on.
type VoiceEvidence struct {
	Document staff.DocumentAddress   `json:"document"`
	Takes    []staff.DocumentAddress `json:"takes" doc:"In the order of takes in the confirmation. Empty after a purge of the Source."`
}

// EvidenceOf leads to the letter and the raw takes for a few minutes.
func (s *Service) EvidenceOf(ctx context.Context, id uuid.UUID) (VoiceEvidence, error) {
	row, err := s.q.GetVoiceConfirmation(ctx, id)
	if row, err = staff.Held(row, err, errConfirmationNotFound); err != nil {
		return VoiceEvidence{}, err
	}
	out := VoiceEvidence{Takes: []staff.DocumentAddress{}}
	out.Document, err = staff.AddressOf(ctx, s.files, row.DocumentKey, staff.DocumentFor, staff.DownloadName(row.DocumentName, path.Ext(row.DocumentKey)))
	if err != nil {
		return VoiceEvidence{}, err
	}
	for _, key := range row.TakeKeys {
		if _, err := s.files.Head(ctx, storage.Private, key); errors.Is(err, storage.ErrNotFound) {
			continue
		} else if err != nil {
			return VoiceEvidence{}, staff.StoreError(err)
		}
		address, err := staff.AddressOf(ctx, s.files, key, staff.DocumentFor, "")
		if err != nil {
			return VoiceEvidence{}, err
		}
		out.Takes = append(out.Takes, address)
	}
	return out, nil
}
