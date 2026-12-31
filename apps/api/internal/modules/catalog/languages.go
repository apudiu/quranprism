package catalog

import (
	"context"
	"time"

	"github.com/google/uuid"
	"golang.org/x/text/language"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// CreateLanguageRequest adds a language (ADM-1).
type CreateLanguageRequest struct {
	Tag         string `json:"tag" maxLength:"20" example:"es-419" doc:"BCP 47, in its usual spelling. Lasts."`
	NameNative  string `json:"name_native" maxLength:"100" doc:"What it calls itself."`
	NameEnglish string `json:"name_english" maxLength:"100"`
	Direction   string `json:"direction" enum:"ltr,rtl"`
}

// UpdateLanguageRequest changes what is there; what is absent stays.
type UpdateLanguageRequest struct {
	NameNative  *string `json:"name_native,omitempty" maxLength:"100"`
	NameEnglish *string `json:"name_english,omitempty" maxLength:"100"`
	Direction   *string `json:"direction,omitempty" enum:"ltr,rtl"`
}

// LanguageView is a language as staff see it.
type LanguageView struct {
	ID          uuid.UUID `json:"id" format:"uuid"`
	Tag         string    `json:"tag" example:"bn"`
	NameNative  string    `json:"name_native" example:"বাংলা"`
	NameEnglish string    `json:"name_english" example:"Bengali"`
	Direction   string    `json:"direction" enum:"ltr,rtl"`
	IsDisabled  bool      `json:"is_disabled" doc:"Out of lists and new choices. Playlists that have it go on."`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

func languageView(l sqlcdb.Language) LanguageView { return LanguageView(l) }

// LanguageFilter narrows the list.
type LanguageFilter struct {
	Disabled string `query:"disabled" enum:"true,false"`
	Search   string `query:"search" maxLength:"100" doc:"Part of the tag or of a name."`
}

// Languages lists them by their English names.
func (s *Service) Languages(ctx context.Context, page pagination.Query, f LanguageFilter) ([]LanguageView, int64, error) {
	rows, err := s.q.ListLanguages(ctx, sqlcdb.ListLanguagesParams{
		IsDisabled: staff.YesOrNo(f.Disabled), Search: staff.TextOrNil(f.Search), PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, func(r sqlcdb.ListLanguagesRow) LanguageView { return languageView(r.Language) },
		func(r sqlcdb.ListLanguagesRow) int64 { return r.Total })
	return items, total, err
}

// isTag says whether a tag is made of registered parts and spelled as everybody spells it,
// so that one language cannot be there twice, as "he" and "iw".
func isTag(tag string) bool {
	t, err := language.Parse(tag)
	return err == nil && t.String() == tag
}

// CreateLanguage adds one.
func (s *Service) CreateLanguage(ctx context.Context, who audit.Actor, req CreateLanguageRequest) (LanguageView, error) {
	if !isTag(req.Tag) {
		return LanguageView{}, byConstraint["languages_tag"]
	}
	p := sqlcdb.CreateLanguageParams{Tag: req.Tag, Direction: req.Direction}
	staff.Put(&p.NameNative, &req.NameNative)
	staff.Put(&p.NameEnglish, &req.NameEnglish)
	var row sqlcdb.Language
	err := s.write(ctx, who, func(tx db.Tx) (c *staff.Change, err error) {
		if row, err = tx.CreateLanguage(ctx, p); err != nil {
			return nil, err
		}
		return staff.Changed("language.create", "language", row.ID, nil, row)
	})
	return languageView(row), err
}

// UpdateLanguage changes names or direction.
func (s *Service) UpdateLanguage(ctx context.Context, who audit.Actor, id uuid.UUID, req UpdateLanguageRequest) (LanguageView, error) {
	return s.changeLanguage(ctx, who, id, "language.update", func(l *sqlcdb.Language) {
		staff.Put(&l.NameNative, req.NameNative)
		staff.Put(&l.NameEnglish, req.NameEnglish)
		staff.Put(&l.Direction, req.Direction)
	})
}

// SetLanguageDisabled takes a language out of lists and new choices, or puts it back (ADM-2).
func (s *Service) SetLanguageDisabled(ctx context.Context, who audit.Actor, id uuid.UUID, disabled bool) (LanguageView, error) {
	return s.changeLanguage(ctx, who, id, disableOrEnable("language", disabled), func(l *sqlcdb.Language) { l.IsDisabled = disabled })
}

func disableOrEnable(what string, disabled bool) string {
	if disabled {
		return what + ".disable"
	}
	return what + ".enable"
}

func (s *Service) changeLanguage(ctx context.Context, who audit.Actor, id uuid.UUID, action string, edit func(*sqlcdb.Language)) (LanguageView, error) {
	var row sqlcdb.Language
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		before, err := tx.LockLanguage(ctx, id)
		if before, err = staff.Held(before, err, errLanguageNotFound); err != nil {
			return nil, err
		}
		row = before
		edit(&row)
		c, err := staff.Changed(action, "language", id, before, row)
		if err != nil || c == nil {
			return nil, err
		}
		row, err = tx.UpdateLanguage(ctx, sqlcdb.UpdateLanguageParams{
			ID: id, NameNative: row.NameNative, NameEnglish: row.NameEnglish, Direction: row.Direction, IsDisabled: row.IsDisabled,
		})
		return c, err
	})
	return languageView(row), err
}
