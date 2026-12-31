package catalog

import (
	"context"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// CreateTranslatorRequest adds a person or a team (TRA-3).
type CreateTranslatorRequest struct {
	LanguageID uuid.UUID `json:"language_id" format:"uuid" doc:"Any but Arabic. Lasts."`
	Name       string    `json:"name" maxLength:"200"`
	Bio        string    `json:"bio,omitempty" maxLength:"4000"`
}

// UpdateTranslatorRequest changes what is there; what is absent stays.
type UpdateTranslatorRequest struct {
	Name *string `json:"name,omitempty" maxLength:"200"`
	Bio  *string `json:"bio,omitempty" maxLength:"4000"`
}

// TranslatorView is a translator as staff see them.
type TranslatorView struct {
	ID         uuid.UUID `json:"id" format:"uuid"`
	LanguageID uuid.UUID `json:"language_id" format:"uuid"`
	Language   string    `json:"language" example:"fr" doc:"The tag."`
	Name       string    `json:"name"`
	Bio        string    `json:"bio"`
	IsDisabled bool      `json:"is_disabled" doc:"Nothing of this Translator is offered to listeners."`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

func translatorView(r sqlcdb.ListTranslatorsRow) TranslatorView {
	t := r.Translator
	return TranslatorView{
		ID: t.ID, LanguageID: t.LanguageID, Language: r.Language, Name: t.Name, Bio: t.Bio,
		IsDisabled: t.IsDisabled, CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
	}
}

// TranslatorFilter narrows the list.
type TranslatorFilter struct {
	Language string `query:"language" doc:"A tag."`
	Disabled string `query:"disabled" enum:"true,false"`
	Search   string `query:"search" maxLength:"100" doc:"Part of the name."`
}

// Translators lists them by name.
func (s *Service) Translators(ctx context.Context, page pagination.Query, f TranslatorFilter) ([]TranslatorView, int64, error) {
	rows, err := s.q.ListTranslators(ctx, sqlcdb.ListTranslatorsParams{
		Language: staff.TextOrNil(f.Language), IsDisabled: staff.YesOrNo(f.Disabled), Search: staff.TextOrNil(f.Search),
		PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, translatorView, func(r sqlcdb.ListTranslatorsRow) int64 { return r.Total })
	return items, total, err
}

// Translator is one of them.
func (s *Service) Translator(ctx context.Context, id uuid.UUID) (TranslatorView, error) {
	rows, err := s.q.ListTranslators(ctx, sqlcdb.ListTranslatorsParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errTranslatorNotFound)
	if err != nil {
		return TranslatorView{}, err
	}
	return translatorView(row), nil
}

// CreateTranslator adds one.
func (s *Service) CreateTranslator(ctx context.Context, who audit.Actor, req CreateTranslatorRequest) (TranslatorView, error) {
	p := sqlcdb.CreateTranslatorParams{LanguageID: req.LanguageID}
	staff.Put(&p.Name, &req.Name)
	staff.Put(&p.Bio, &req.Bio)
	var id uuid.UUID
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		row, err := tx.CreateTranslator(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		return staff.Changed("translator.create", "translator", id, nil, row)
	})
	if err != nil {
		return TranslatorView{}, err
	}
	return s.Translator(ctx, id)
}

// UpdateTranslator changes name or bio.
func (s *Service) UpdateTranslator(ctx context.Context, who audit.Actor, id uuid.UUID, req UpdateTranslatorRequest) (TranslatorView, error) {
	return s.changeTranslator(ctx, who, id, "translator.update", func(t *sqlcdb.Translator) {
		staff.Put(&t.Name, req.Name)
		staff.Put(&t.Bio, req.Bio)
	})
}

// SetTranslatorDisabled takes everything of this Translator out, or puts it back (ADM-3).
func (s *Service) SetTranslatorDisabled(ctx context.Context, who audit.Actor, id uuid.UUID, disabled bool) (TranslatorView, error) {
	return s.changeTranslator(ctx, who, id, disableOrEnable("translator", disabled), func(t *sqlcdb.Translator) { t.IsDisabled = disabled })
}

func (s *Service) changeTranslator(ctx context.Context, who audit.Actor, id uuid.UUID, action string, edit func(*sqlcdb.Translator)) (TranslatorView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		before, err := tx.LockTranslator(ctx, id)
		if before, err = staff.Held(before, err, errTranslatorNotFound); err != nil {
			return nil, err
		}
		after := before
		edit(&after)
		c, err := staff.Changed(action, "translator", id, before, after)
		if err != nil || c == nil {
			return nil, err
		}
		_, err = tx.UpdateTranslator(ctx, sqlcdb.UpdateTranslatorParams{ID: id, Name: after.Name, Bio: after.Bio, IsDisabled: after.IsDisabled})
		return c, err
	})
	if err != nil {
		return TranslatorView{}, err
	}
	return s.Translator(ctx, id)
}
