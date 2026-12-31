package catalog

import (
	"context"
	"net/http"
	"strings"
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

// The states of an Edition.
const (
	draft     = "draft"
	demo      = "demo" // waits for a permission, and is seen in a demo installation only (SRC-16)
	published = "published"
	disabled  = "disabled"
)

// CreateEditionRequest adds one published form of a translator's work (TRA-9). It is a draft.
type CreateEditionRequest struct {
	Slug         string    `json:"slug" minLength:"1" maxLength:"80" pattern:"^[a-z0-9]+(-[a-z0-9]+)*$" doc:"Stands in addresses that people share. Lasts."`
	TranslatorID uuid.UUID `json:"translator_id" format:"uuid" doc:"Lasts."`
	SourceID     uuid.UUID `json:"source_id" format:"uuid" doc:"Whoever published it. Lasts: from another Source it is another Edition."`
	Title        string    `json:"title" maxLength:"300"`
	Year         int16     `json:"year,omitempty" doc:"0 for none."`
	Edition      string    `json:"edition,omitempty" maxLength:"100" example:"2nd edition"`
	ISBN         string    `json:"isbn,omitempty" maxLength:"20"`
	Reviser      string    `json:"reviser,omitempty" maxLength:"200"`
	Numbering    string    `json:"numbering,omitempty" enum:"standard,other" default:"standard" doc:"standard: the Ayahs are counted as we count them, 6,236. Everything else needs a mapping."`
}

// UpdateEditionRequest changes what is there; what is absent stays.
type UpdateEditionRequest struct {
	Title     *string `json:"title,omitempty" maxLength:"300"`
	Year      *int16  `json:"year,omitempty" doc:"0 for none."`
	Edition   *string `json:"edition,omitempty" maxLength:"100"`
	ISBN      *string `json:"isbn,omitempty" maxLength:"20"`
	Reviser   *string `json:"reviser,omitempty" maxLength:"200"`
	Numbering *string `json:"numbering,omitempty" enum:"standard,other"`
}

// EditionView is an Edition as staff see it.
type EditionView struct {
	ID             uuid.UUID `json:"id" format:"uuid"`
	Slug           string    `json:"slug"`
	TranslatorID   uuid.UUID `json:"translator_id" format:"uuid"`
	TranslatorName string    `json:"translator_name"`
	Language       string    `json:"language" doc:"The tag."`
	SourceID       uuid.UUID `json:"source_id" format:"uuid"`
	SourceSlug     string    `json:"source_slug"`
	SourceName     string    `json:"source_name"`
	Title          string    `json:"title"`
	Year           *int16    `json:"year"`
	Edition        string    `json:"edition"`
	ISBN           string    `json:"isbn" doc:"Without hyphens."`
	Reviser        string    `json:"reviser"`
	Numbering      string    `json:"numbering" enum:"standard,other"`
	State          string    `json:"state" enum:"draft,demo,published,disabled" doc:"published does not say that listeners get it: its permission may have ended since."`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

func editionView(r sqlcdb.ListEditionsRow) EditionView {
	e := r.Edition
	return EditionView{
		ID: e.ID, Slug: e.Slug, TranslatorID: e.TranslatorID, TranslatorName: r.TranslatorName, Language: r.Language,
		SourceID: e.SourceID, SourceSlug: r.SourceSlug, SourceName: r.SourceName, Title: e.Title, Year: e.Year, Edition: e.Edition,
		ISBN: e.Isbn, Reviser: e.Reviser, Numbering: e.Numbering, State: e.State, CreatedAt: e.CreatedAt, UpdatedAt: e.UpdatedAt,
	}
}

// EditionFilter narrows the list.
type EditionFilter struct {
	TranslatorID param.ID `query:"translator_id" format:"uuid"`
	SourceID     param.ID `query:"source_id" format:"uuid"`
	Language     string   `query:"language" doc:"A tag."`
	State        string   `query:"state" enum:"draft,demo,published,disabled"`
	Search       string   `query:"search" maxLength:"100" doc:"Part of the slug, the title or the Translator's name."`
}

// Editions lists them by title.
func (s *Service) Editions(ctx context.Context, page pagination.Query, f EditionFilter) ([]EditionView, int64, error) {
	rows, err := s.q.ListEditions(ctx, sqlcdb.ListEditionsParams{
		TranslatorID: staff.OrNull(f.TranslatorID.Ptr()), SourceID: staff.OrNull(f.SourceID.Ptr()), Language: staff.TextOrNil(f.Language),
		State: staff.TextOrNil(f.State), Search: staff.TextOrNil(f.Search), PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, editionView, func(r sqlcdb.ListEditionsRow) int64 { return r.Total })
	return items, total, err
}

// Edition is one of them.
func (s *Service) Edition(ctx context.Context, id uuid.UUID) (EditionView, error) {
	rows, err := s.q.ListEditions(ctx, sqlcdb.ListEditionsParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errEditionNotFound)
	if err != nil {
		return EditionView{}, err
	}
	return editionView(row), nil
}

// isbnOf takes the hyphens out, and refuses a number whose check digit is wrong.
func isbnOf(s string) (string, error) {
	s = strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(s))
	sum := 0
	for i, r := range s {
		digit := int(r - '0')
		if r == 'X' && i == 9 && len(s) == 10 {
			digit = 10
		} else if r < '0' || r > '9' {
			return "", errISBN
		}
		if len(s) == 10 {
			sum += (10 - i) * digit
		} else {
			sum += (1 + i%2*2) * digit
		}
	}
	if s == "" || len(s) == 10 && sum%11 == 0 || len(s) == 13 && sum%10 == 0 {
		return s, nil
	}
	return "", errISBN
}

func yearOf(year int16) *int16 {
	if year == 0 {
		return nil
	}
	return &year
}

// CreateEdition adds one, as a draft.
func (s *Service) CreateEdition(ctx context.Context, who audit.Actor, req CreateEditionRequest) (EditionView, error) {
	isbn, err := isbnOf(req.ISBN)
	if err != nil {
		return EditionView{}, err
	}
	p := sqlcdb.CreateEditionParams{
		Slug: req.Slug, TranslatorID: req.TranslatorID, SourceID: req.SourceID, Year: yearOf(req.Year), Isbn: isbn, Numbering: req.Numbering,
	}
	staff.Put(&p.Title, &req.Title)
	staff.Put(&p.Edition, &req.Edition)
	staff.Put(&p.Reviser, &req.Reviser)
	var id uuid.UUID
	err = s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		if err := openSource(ctx, tx, req.SourceID, httperr.Invalid("source_id", "there is no such Source")); err != nil {
			return nil, err
		}
		row, err := tx.CreateEdition(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		return staff.Changed("edition.create", "edition", id, nil, row)
	})
	if err != nil {
		return EditionView{}, err
	}
	return s.Edition(ctx, id)
}

// UpdateEdition changes what is said about it. What it is, stays.
func (s *Service) UpdateEdition(ctx context.Context, who audit.Actor, id uuid.UUID, req UpdateEditionRequest) (EditionView, error) {
	return s.changeEdition(ctx, who, id, "edition.update", func(_ db.Tx, e *sqlcdb.Edition) (err error) {
		staff.Put(&e.Title, req.Title)
		staff.Put(&e.Edition, req.Edition)
		staff.Put(&e.Reviser, req.Reviser)
		staff.Put(&e.Numbering, req.Numbering)
		if req.Year != nil {
			e.Year = yearOf(*req.Year)
		}
		if req.ISBN != nil {
			e.Isbn, err = isbnOf(*req.ISBN)
		}
		return err
	})
}

// PublishEdition says that it may be offered. It names everything that is missing for that
// at once (SRC-1, SRC-4, SRC-19). What listeners then get is decided anew each time.
func (s *Service) PublishEdition(ctx context.Context, who audit.Actor, id uuid.UUID) (EditionView, error) {
	return s.changeEdition(ctx, who, id, "edition.publish", func(tx db.Tx, e *sqlcdb.Edition) error {
		if e.State != draft && e.State != demo {
			return staff.StateConflict("an Edition", e.State)
		}
		if err := mayPublishEdition(ctx, tx, id); err != nil {
			return err
		}
		e.State = published
		return nil
	})
}

func mayPublishEdition(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	has, err := tx.GetEditionStanding(ctx, id)
	if err != nil {
		return err
	}
	return missingFor([]need{
		{has.SourceApproved, "source.approval", "its Source is not approved"},
		{has.TextDisplayCovered, "permission.text_display", "no permission in force allows its text to be shown"},
		{has.TranslatorEnabled, "translator.enabled", "its Translator is disabled"},
		{has.HasText, "edition.text", "it has no published text: import one, or publish the one that is there"},
	})
}

// need is something without which nothing is published.
type need struct {
	met        bool
	what, says string
}

// missingFor names all that is missing at once.
func missingFor(needs []need) error {
	var missing []httperr.FieldProblem
	for _, n := range needs {
		if !n.met {
			missing = append(missing, httperr.FieldProblem{Location: n.what, Message: n.says})
		}
	}
	if len(missing) == 0 {
		return nil
	}
	return &httperr.E{
		Status: http.StatusUnprocessableEntity, Code: "permission_missing",
		Message: "this cannot be published yet", Details: missing,
	}
}

// DemoEdition shows it in a demo installation, and nowhere else.
func (s *Service) DemoEdition(ctx context.Context, who audit.Actor, id uuid.UUID) (EditionView, error) {
	return s.moveEdition(ctx, who, id, "edition.demo", demo, draft)
}

// DisableEdition takes it out at once (ADM-3).
func (s *Service) DisableEdition(ctx context.Context, who audit.Actor, id uuid.UUID) (EditionView, error) {
	return s.moveEdition(ctx, who, id, "edition.disable", disabled, draft, demo, published)
}

// EnableEdition makes a draft of it, which has to be published again.
func (s *Service) EnableEdition(ctx context.Context, who audit.Actor, id uuid.UUID) (EditionView, error) {
	return s.moveEdition(ctx, who, id, "edition.enable", draft, disabled)
}

func (s *Service) moveEdition(ctx context.Context, who audit.Actor, id uuid.UUID, action, to string, from ...string) (EditionView, error) {
	return s.changeEdition(ctx, who, id, action, func(_ db.Tx, e *sqlcdb.Edition) error {
		for _, state := range from {
			if e.State == state {
				e.State = to
				return nil
			}
		}
		return staff.StateConflict("an Edition", e.State)
	})
}

func (s *Service) changeEdition(ctx context.Context, who audit.Actor, id uuid.UUID, action string, edit func(db.Tx, *sqlcdb.Edition) error) (EditionView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		of, err := tx.GetEdition(ctx, id) // its Source never changes, and is locked first
		if of, err = staff.Held(of, err, errEditionNotFound); err != nil {
			return nil, err
		}
		if err := openSource(ctx, tx, of.SourceID, errSourceNotFound); err != nil {
			return nil, err
		}
		before, err := tx.LockEdition(ctx, id)
		if err != nil {
			return nil, err
		}
		after := before
		if err := edit(tx, &after); err != nil {
			return nil, err
		}
		c, err := staff.Changed(action, "edition", id, before, after)
		if err != nil || c == nil {
			return nil, err
		}
		_, err = tx.UpdateEdition(ctx, sqlcdb.UpdateEditionParams{
			ID: id, Title: after.Title, Year: after.Year, Edition: after.Edition, Isbn: after.Isbn,
			Reviser: after.Reviser, Numbering: after.Numbering, State: after.State,
		})
		return c, err
	})
	if err != nil {
		return EditionView{}, err
	}
	return s.Edition(ctx, id)
}
