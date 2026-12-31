package recitation

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// CreateListeningCheckRequest says that somebody listened to a whole Surah against its text
// (SRC-15, S64).
type CreateListeningCheckRequest struct {
	Surah            int16      `json:"surah" minimum:"1" maximum:"114"`
	TextVersionID    *uuid.UUID `json:"text_version_id,omitempty" format:"uuid" doc:"The text that was compared. None for Arabic."`
	FilesSHA256      string     `json:"files_sha256" pattern:"^[0-9a-f]{64}$" doc:"Of the files that were listened to, as get-reciter-surah gave it. If there are others by now, the check is refused."`
	ListenedBy       string     `json:"listened_by" maxLength:"200" doc:"By name. Compared with the Reciter and with who signed for the voice, which only finds mistakes: ask the person as well."`
	IsNotTheNarrator bool       `json:"is_not_the_narrator" doc:"Has to be true."`
	ListenedToAll    bool       `json:"listened_to_all" doc:"Has to be true: every file of the Surah, to its end."`
}

// ListeningCheckView is one as staff see it.
type ListeningCheckView struct {
	ID              uuid.UUID  `json:"id" format:"uuid"`
	ReciterID       uuid.UUID  `json:"reciter_id" format:"uuid"`
	Surah           int16      `json:"surah"`
	TextVersionID   *uuid.UUID `json:"text_version_id" format:"uuid"`
	Holds           bool       `json:"holds" doc:"The files are still those that were listened to, and nobody has withdrawn it."`
	ListenedBy      string     `json:"listened_by" doc:"A dash after the account of this member of staff was erased. The check still counts."`
	CreatedBy       *uuid.UUID `json:"created_by" format:"uuid"`
	CreatedByName   *string    `json:"created_by_name"`
	CreatedAt       time.Time  `json:"created_at"`
	EndedAt         *time.Time `json:"ended_at" doc:"Since then there are other files, or the one who listened turned out to be the narrator, by name."`
	WithdrawnAt     *time.Time `json:"withdrawn_at"`
	WithdrawnReason string     `json:"withdrawn_reason"`
	WithdrawnBy     *uuid.UUID `json:"withdrawn_by" format:"uuid"`
	WithdrawnByName *string    `json:"withdrawn_by_name"`
}

func listeningCheckView(row sqlcdb.ListListeningChecksRow) ListeningCheckView {
	c := row.ListeningCheckList
	return ListeningCheckView{
		ID: c.ID, ReciterID: c.ReciterID, Surah: c.SurahID, TextVersionID: staff.IDOrNil(c.TextVersionID), Holds: c.Holds, ListenedBy: c.ListenedBy,
		CreatedBy: staff.IDOrNil(c.CreatedBy), CreatedByName: row.CreatedByName, CreatedAt: c.CreatedAt, EndedAt: staff.TimeOrNil(c.EndedAt),
		WithdrawnAt: staff.TimeOrNil(c.WithdrawnAt), WithdrawnReason: c.WithdrawnReason, WithdrawnBy: staff.IDOrNil(c.WithdrawnBy), WithdrawnByName: row.WithdrawnByName,
	}
}

// ListeningCheckFilter narrows the list.
type ListeningCheckFilter struct {
	Surah int16 `query:"surah" minimum:"0" maximum:"114" doc:"0 for all."`
}

// ListeningChecks lists those of a Reciter by Surah, the last one first.
func (s *Service) ListeningChecks(ctx context.Context, reciter uuid.UUID, page pagination.Query, f ListeningCheckFilter) ([]ListeningCheckView, int64, error) {
	if _, err := s.Reciter(ctx, reciter); err != nil {
		return nil, 0, err
	}
	rows, err := s.q.ListListeningChecks(ctx, sqlcdb.ListListeningChecksParams{
		ReciterID: staff.Given(reciter), SurahID: surahOrNil(f.Surah), PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, listeningCheckView, func(r sqlcdb.ListListeningChecksRow) int64 { return r.Total })
	return items, total, err
}

func (s *Service) listeningCheck(ctx context.Context, id uuid.UUID) (ListeningCheckView, error) {
	rows, err := s.q.ListListeningChecks(ctx, sqlcdb.ListListeningChecksParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errCheckNotFound)
	if err != nil {
		return ListeningCheckView{}, err
	}
	return listeningCheckView(row), nil
}

// AddListeningCheck writes one down. It is about exactly the files of now: another file, or
// another way of reading, ends it.
func (s *Service) AddListeningCheck(ctx context.Context, who audit.Actor, reciter uuid.UUID, req CreateListeningCheckRequest) (ListeningCheckView, error) {
	p := sqlcdb.CreateListeningCheckParams{
		ReciterID: reciter, SurahID: req.Surah, TextVersionID: staff.OrNull(req.TextVersionID), ListenedBy: strings.TrimSpace(req.ListenedBy),
		IsNotTheNarrator: req.IsNotTheNarrator, ListenedToAll: req.ListenedToAll, FilesSha256: req.FilesSHA256, CreatedBy: staff.ActorID(who),
	}
	var id uuid.UUID
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		r, err := lockReciter(ctx, tx, reciter, catalog.OpenSources)
		if err != nil {
			return nil, err
		}
		if isArabic(r) && req.TextVersionID != nil {
			return nil, errOneArabicText
		}
		if is, err := narrates(ctx, tx, r, p.ListenedBy); err != nil {
			return nil, err
		} else if is {
			return nil, errOwnVoice
		}
		there, err := tx.SurahFilesSha256(ctx, sqlcdb.SurahFilesSha256Params{ReciterID: reciter, TextVersionID: p.TextVersionID, SurahID: req.Surah})
		switch {
		case err != nil:
			return nil, err
		case there == "":
			return nil, errNotWhole
		case there != req.FilesSHA256:
			return nil, errFilesChanged
		}
		row, err := tx.CreateListeningCheck(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		return staff.Changed("listening_check.create", "listening_check", id, nil, row)
	})
	if err != nil {
		return ListeningCheckView{}, err
	}
	return s.listeningCheck(ctx, id)
}

// WithdrawListeningCheck ends one, as when somebody finds a mistake that was not heard.
func (s *Service) WithdrawListeningCheck(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) (ListeningCheckView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		before, err := tx.GetListeningCheck(ctx, id)
		if before, err = staff.Held(before, err, errCheckNotFound); err != nil {
			return nil, err
		}
		if _, err := lockReciter(ctx, tx, before.ReciterID, catalog.OpenSources); err != nil {
			return nil, err
		}
		after, err := tx.WithdrawListeningCheck(ctx, sqlcdb.WithdrawListeningCheckParams{ID: id, Reason: strings.TrimSpace(reason), WithdrawnBy: staff.ActorID(who)})
		if after, err = staff.Held(after, err, errWithdrawn); err != nil {
			return nil, err
		}
		c, err := staff.Changed("listening_check.withdraw", "listening_check", id, before, after)
		if err != nil {
			return nil, err
		}
		c.Changes["surahs_withdrawn"], err = withdrawFallen(ctx, tx, before.ReciterID, &before.SurahID, "its listening check was withdrawn")
		return c, err
	})
	if err != nil {
		return ListeningCheckView{}, err
	}
	return s.listeningCheck(ctx, id)
}
