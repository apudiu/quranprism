package recitation

import (
	"context"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
)

// The states of a Reciter.
const (
	draft     = "draft"
	demo      = "demo"
	published = "published"
	disabled  = "disabled"
)

// The kinds of a Reciter (REC-16).
const (
	hosted   = "hosted"
	streamed = "streamed"
)

// CreateReciterRequest adds one voice in one Language. What makes a Reciter who they are
// lasts: another style, or another Edition, is another Reciter.
type CreateReciterRequest struct {
	Slug           string     `json:"slug" minLength:"1" maxLength:"80" pattern:"^[a-z0-9]+(-[a-z0-9]+)*$" example:"example-reciter-murattal" doc:"Stands in addresses that people share. Lasts."`
	Name           string     `json:"name,omitempty" maxLength:"200" doc:"As the publisher names the voice. Leave it out only together with not_named."`
	NotNamed       bool       `json:"not_named,omitempty" doc:"The publisher does not name the voice, which listeners are then told."`
	LanguageID     uuid.UUID  `json:"language_id" format:"uuid" doc:"Lasts."`
	SourceID       uuid.UUID  `json:"source_id" format:"uuid" doc:"Whose recording it is. May be another one than that of the Edition. Lasts."`
	EditionID      *uuid.UUID `json:"edition_id,omitempty" format:"uuid" doc:"The one Edition that is read, of the same Language. None for Arabic. Lasts."`
	Kind           string     `json:"kind" enum:"hosted,streamed" doc:"hosted: we keep the files. streamed: they are played from the Source. Lasts."`
	Commissioned   bool       `json:"commissioned" doc:"Recorded for us, and not by the publisher. Then the voice has to be named. Lasts."`
	Style          *string    `json:"style,omitempty" enum:"murattal,mujawwad,muallim" doc:"Arabic only."`
	Riwayah        *string    `json:"riwayah,omitempty" maxLength:"40" example:"hafs" doc:"Arabic only, and only hafs: another reading has other words than our text."`
	ReadByAMan     *bool      `json:"read_by_a_man,omitempty" doc:"Arabic only: whoever creates the Reciter confirms it."`
	ReadsAdded     *bool      `json:"reads_added,omitempty" doc:"Needed for a translation: does the voice read the words that the translator added in brackets?"`
	ReadsNotes     *bool      `json:"reads_notes,omitempty" doc:"Needed for a translation: does it read the notes?"`
	ReadsBismillah *bool      `json:"reads_bismillah,omitempty" doc:"Needed for a translation: does it read the Bismillah before a Surah?"`
}

// UpdateReciterRequest changes what is there; what is absent stays.
type UpdateReciterRequest struct {
	Name           *string `json:"name,omitempty" maxLength:"200" doc:"Ends the listening checks of whoever has this name. For what was recorded for us it also withdraws the voice confirmations, unless only case, blanks or signs change: the narrator signs anew."`
	NotNamed       bool    `json:"not_named,omitempty" doc:"Takes the name away."`
	ReadsAdded     *bool   `json:"reads_added,omitempty"`
	ReadsNotes     *bool   `json:"reads_notes,omitempty"`
	ReadsBismillah *bool   `json:"reads_bismillah,omitempty"`
	Discards       *int64  `json:"discards,omitempty" minimum:"0" doc:"What is there was read in the old way, so a change of what is read lets go of all of it. Say how many files that are; the refusal without it names the number."`
}

// ReciterView is a Reciter as staff see it.
type ReciterView struct {
	ID             uuid.UUID  `json:"id" format:"uuid"`
	Slug           string     `json:"slug"`
	Name           *string    `json:"name" doc:"Null: not named by the publisher."`
	Language       string     `json:"language" doc:"The tag."`
	SourceID       uuid.UUID  `json:"source_id" format:"uuid"`
	SourceSlug     string     `json:"source_slug"`
	SourceName     string     `json:"source_name"`
	EditionID      *uuid.UUID `json:"edition_id" format:"uuid" doc:"Null for Arabic."`
	EditionTitle   *string    `json:"edition_title"`
	Kind           string     `json:"kind" enum:"hosted,streamed"`
	Commissioned   bool       `json:"commissioned"`
	Style          *string    `json:"style" enum:"murattal,mujawwad,muallim"`
	Riwayah        *string    `json:"riwayah" enum:"hafs"`
	ReadsAdded     *bool      `json:"reads_added"`
	ReadsNotes     *bool      `json:"reads_notes"`
	ReadsBismillah *bool      `json:"reads_bismillah"`
	ReadingIsFixed bool       `json:"reading_is_fixed" doc:"A Surah was published, so what is read cannot change any more."`
	IsConfirmed    bool       `json:"is_confirmed" doc:"There is a voice confirmation that was not withdrawn."`
	State          string     `json:"state" enum:"draft,demo,published,disabled"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

func reciterView(row sqlcdb.ListRecitersRow) ReciterView {
	r := row.Reciter
	return ReciterView{
		ID: r.ID, Slug: r.Slug, Name: r.Name, Language: row.Language, SourceID: r.SourceID, SourceSlug: row.SourceSlug, SourceName: row.SourceName,
		EditionID: staff.IDOrNil(r.EditionID), EditionTitle: row.EditionTitle, Kind: r.Kind, Commissioned: r.Commissioned, Style: r.Style, Riwayah: r.Riwayah,
		ReadsAdded: r.ReadsAdded, ReadsNotes: r.ReadsNotes, ReadsBismillah: r.ReadsBismillah, ReadingIsFixed: r.ReadingFixedAt.Valid,
		IsConfirmed: row.IsConfirmed, State: r.State, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
	}
}

// ReciterFilter narrows the list.
type ReciterFilter struct {
	SourceID  param.ID `query:"source_id" format:"uuid"`
	EditionID param.ID `query:"edition_id" format:"uuid"`
	Language  string   `query:"language" doc:"A tag."`
	State     string   `query:"state" enum:"draft,demo,published,disabled"`
	Search    string   `query:"search" maxLength:"100" doc:"Part of the slug or the name."`
}

// Reciters lists them by name, those without one at the end.
func (s *Service) Reciters(ctx context.Context, page pagination.Query, f ReciterFilter) ([]ReciterView, int64, error) {
	rows, err := s.q.ListReciters(ctx, sqlcdb.ListRecitersParams{
		SourceID: staff.OrNull(f.SourceID.Ptr()), EditionID: staff.OrNull(f.EditionID.Ptr()), Language: staff.TextOrNil(f.Language),
		State: staff.TextOrNil(f.State), Search: staff.TextOrNil(f.Search), PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, reciterView, func(r sqlcdb.ListRecitersRow) int64 { return r.Total })
	return items, total, err
}

// Reciter is one of them.
func (s *Service) Reciter(ctx context.Context, id uuid.UUID) (ReciterView, error) {
	rows, err := s.q.ListReciters(ctx, sqlcdb.ListRecitersParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errReciterNotFound)
	if err != nil {
		return ReciterView{}, err
	}
	return reciterView(row), nil
}

// CreateReciter adds one, as a draft. What does not fit together, the database refuses.
func (s *Service) CreateReciter(ctx context.Context, who audit.Actor, req CreateReciterRequest) (ReciterView, error) {
	p := sqlcdb.CreateReciterParams{
		Slug: req.Slug, LanguageID: req.LanguageID, SourceID: req.SourceID, EditionID: staff.OrNull(req.EditionID),
		Kind: req.Kind, Commissioned: req.Commissioned, Style: req.Style, Riwayah: req.Riwayah, ReadByAMan: req.ReadByAMan,
		ReadsAdded: req.ReadsAdded, ReadsNotes: req.ReadsNotes, ReadsBismillah: req.ReadsBismillah,
	}
	if name := strings.TrimSpace(req.Name); (name == "") != req.NotNamed {
		return ReciterView{}, errNameOrNone
	} else if name != "" {
		p.Name = &name
	}
	var id uuid.UUID
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		sources := []uuid.UUID{req.SourceID}
		if req.EditionID != nil {
			of, err := tx.GetEdition(ctx, *req.EditionID)
			if of, err = staff.Held(of, err, errNoSuchEdition); err != nil {
				return nil, err
			}
			sources = append(sources, of.SourceID)
		}
		if err := catalog.OpenSources(ctx, tx, httperr.Invalid("source_id", "there is no such Source"), sources...); err != nil {
			return nil, err
		}
		row, err := tx.CreateReciter(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		return staff.Changed("reciter.create", "reciter", id, nil, row)
	})
	if err != nil {
		return ReciterView{}, err
	}
	return s.Reciter(ctx, id)
}

// UpdateReciter changes the name and, until a Surah was published, what is read (REC-14).
func (s *Service) UpdateReciter(ctx context.Context, who audit.Actor, id uuid.UUID, req UpdateReciterRequest) (ReciterView, error) {
	if req.Name != nil && req.NotNamed {
		return ReciterView{}, errNameOrNone
	}
	return s.changeReciter(ctx, who, id, "reciter.update", func(tx db.Tx, r *sqlcdb.Reciter) (map[string]any, error) {
		if req.NotNamed {
			r.Name = nil
		} else if req.Name != nil {
			name := strings.TrimSpace(*req.Name)
			r.Name = &name
		}
		reads := false
		for _, c := range []struct {
			sent *bool
			is   **bool
		}{{req.ReadsAdded, &r.ReadsAdded}, {req.ReadsNotes, &r.ReadsNotes}, {req.ReadsBismillah, &r.ReadsBismillah}} {
			if c.sent != nil && (*c.is == nil || **c.is != *c.sent) {
				*c.is, reads = c.sent, true
			}
		}
		if !reads {
			return nil, nil
		}
		if isArabic(*r) {
			return nil, byConstraint["reciters_of_arabic"]
		}
		return letGo(ctx, tx, *r, req.Discards)
	})
}

// letGo ends everything that was read in the way that is about to change. Nobody does that
// without having been told how much it is.
func letGo(ctx context.Context, tx db.Tx, r sqlcdb.Reciter, said *int64) (map[string]any, error) {
	if r.ReadingFixedAt.Valid {
		return nil, byConstraint["reciters_reading_is_fixed"]
	}
	files, err := tx.CountWhatWasRead(ctx, r.ID)
	if err != nil {
		return nil, err
	}
	if said == nil && files > 0 || said != nil && *said != files {
		return nil, &httperr.E{
			Status: http.StatusConflict, Code: "files_would_be_discarded",
			Message: fmt.Sprintf("%d files were read in the old way, and this lets go of all of them. Send that number as discards if you want it", files),
			Details: []httperr.FieldProblem{{Location: "body.discards", Message: strconv.FormatInt(files, 10)}},
		}
	}
	if err := tx.LetFilesGo(ctx, r.ID); err != nil {
		return nil, err
	}
	if err := tx.DiscardUploads(ctx, r.ID); err != nil {
		return nil, err
	}
	// None of its Surahs was ever published, or what is read could not change.
	_, err = tx.EndListeningChecks(ctx, sqlcdb.EndListeningChecksParams{ReciterID: r.ID})
	return map[string]any{"discarded": files}, err
}

// DisableReciter takes the voice out at once.
func (s *Service) DisableReciter(ctx context.Context, who audit.Actor, id uuid.UUID) (ReciterView, error) {
	return s.moveReciter(ctx, who, id, "reciter.disable", disabled, draft, demo, published)
}

// EnableReciter makes a draft of it, which has to be published again.
func (s *Service) EnableReciter(ctx context.Context, who audit.Actor, id uuid.UUID) (ReciterView, error) {
	return s.moveReciter(ctx, who, id, "reciter.enable", draft, disabled)
}

func (s *Service) moveReciter(ctx context.Context, who audit.Actor, id uuid.UUID, action, to string, from ...string) (ReciterView, error) {
	return s.changeReciter(ctx, who, id, action, func(_ db.Tx, r *sqlcdb.Reciter) (map[string]any, error) {
		if !slices.Contains(from, r.State) {
			return nil, staff.StateConflict("a Reciter", r.State)
		}
		r.State = to
		return nil, nil
	})
}

// changeReciter writes what edit made of the row. What edit returns goes into the audit log, too.
func (s *Service) changeReciter(ctx context.Context, who audit.Actor, id uuid.UUID, action string,
	edit func(db.Tx, *sqlcdb.Reciter) (map[string]any, error),
) (ReciterView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		before, err := lockReciter(ctx, tx, id, catalog.OpenSources)
		if err != nil {
			return nil, err
		}
		after := before
		more, err := edit(tx, &after)
		if err != nil {
			return nil, err
		}
		c, err := staff.Changed(action, "reciter", id, before, after)
		if err != nil || c == nil {
			return nil, err
		}
		follows, err := renamed(ctx, tx, who, before, after)
		if err != nil {
			return nil, err
		}
		maps.Copy(c.Changes, more)
		maps.Copy(c.Changes, follows)
		_, err = tx.UpdateReciter(ctx, sqlcdb.UpdateReciterParams{
			ID: id, Name: after.Name, ReadsAdded: after.ReadsAdded, ReadsNotes: after.ReadsNotes, ReadsBismillah: after.ReadsBismillah, State: after.State,
		})
		return c, err
	})
	if err != nil {
		return ReciterView{}, err
	}
	return s.Reciter(ctx, id)
}
