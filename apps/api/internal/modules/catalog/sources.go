package catalog

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/net/idna"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// The states of a Source. Only an approved one can be shown or played (SRC-1).
const (
	proposed  = "proposed"
	approved  = "approved"
	refused   = "refused"   // by us
	withdrawn = "withdrawn" // the rights holder declined, or its terms ended
)

// CreateSourceRequest adds a publisher or rights holder. It is proposed until it is approved.
type CreateSourceRequest struct {
	Slug        string `json:"slug" minLength:"1" maxLength:"80" pattern:"^[a-z0-9]+(-[a-z0-9]+)*$" example:"example-press" doc:"Stands in addresses that people share. Lasts."`
	Name        string `json:"name" maxLength:"200"`
	Kind        string `json:"kind" enum:"institution,publisher,university_press"`
	URL         string `json:"url" maxLength:"500" example:"https://example.org" doc:"Its own site. Listeners get this as a link."`
	Description string `json:"description,omitempty" maxLength:"4000" doc:"How it describes its approach, in its own words and never in ours. Needed for the approval."`
}

// UpdateSourceRequest changes what is there; what is absent stays.
type UpdateSourceRequest struct {
	Name        *string `json:"name,omitempty" maxLength:"200"`
	Kind        *string `json:"kind,omitempty" enum:"institution,publisher,university_press"`
	URL         *string `json:"url,omitempty" maxLength:"500"`
	Description *string `json:"description,omitempty" maxLength:"4000"`
}

// SourceCriteria are the questions of SRC-2 and SRC-3. Each has to be answered, and only a
// Source with five times yes can be approved.
type SourceCriteria struct {
	RecognisedPublisher bool `json:"recognised_publisher" doc:"Is it an Islamic institution or ministry, an established publisher that has issued the work, or a university press?"`
	NamedTranslator     bool `json:"named_translator" doc:"Do its works name the translator, the team or the reciter?"`
	IdentifiableEdition bool `json:"identifiable_edition" doc:"Can the edition of each work be told?"`
	TraceableOrigin     bool `json:"traceable_origin" doc:"Can the origin of its files be traced?"`
	NoCopy              bool `json:"no_copy" doc:"Is it the publisher itself, and no mirror, scraped copy, anonymous upload or dataset without records?"`
}

type criterion struct {
	name, unmet string
	met         bool
}

func (c SourceCriteria) all() []criterion {
	return []criterion{
		{"recognised_publisher", "this is no recognised publisher", c.RecognisedPublisher},
		{"named_translator", "its works do not name who made them", c.NamedTranslator},
		{"identifiable_edition", "the edition cannot be told", c.IdentifiableEdition},
		{"traceable_origin", "the origin cannot be traced", c.TraceableOrigin},
		{"no_copy", "this is a copy of somebody else's", c.NoCopy},
	}
}

// ApproveSourceRequest holds the answers, and why.
type ApproveSourceRequest struct {
	Criteria SourceCriteria `json:"criteria"`
	Reason   string         `json:"reason" minLength:"1" maxLength:"2000"`
}

// SourceView is a Source as staff see it.
type SourceView struct {
	ID            uuid.UUID  `json:"id" format:"uuid"`
	Slug          string     `json:"slug"`
	Name          string     `json:"name"`
	Kind          string     `json:"kind" enum:"institution,publisher,university_press"`
	URL           string     `json:"url"`
	Description   string     `json:"description"`
	State         string     `json:"state" enum:"proposed,approved,refused,withdrawn"`
	CriteriaMet   []string   `json:"criteria_met" doc:"The questions that were answered with yes at the last approval."`
	Reason        string     `json:"reason" doc:"Of the last decision. The earlier ones are in the audit log."`
	DecidedBy     *uuid.UUID `json:"decided_by" format:"uuid" doc:"Null also when it was not a person, or somebody who is no longer there."`
	DecidedByName *string    `json:"decided_by_name"`
	DecidedAt     *time.Time `json:"decided_at"`
	PurgeAskedAt  *time.Time `json:"purge_asked_at" doc:"Since then nothing can be added any more, and its texts and recordings are being deleted. While purged_at is null, the purge can be asked for again."`
	PurgedAt      *time.Time `json:"purged_at" doc:"Since then all of its texts and recordings are gone for good."`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

func sourceView(r sqlcdb.ListSourcesRow) SourceView {
	s := r.Source
	return SourceView{
		ID: s.ID, Slug: s.Slug, Name: s.Name, Kind: s.Kind, URL: s.Url, Description: s.Description, State: s.State,
		CriteriaMet: s.Criteria, Reason: s.Reason, DecidedBy: staff.IDOrNil(s.DecidedBy), DecidedByName: r.DecidedByName,
		DecidedAt: staff.TimeOrNil(s.DecidedAt), PurgeAskedAt: staff.TimeOrNil(s.PurgeAskedAt), PurgedAt: staff.TimeOrNil(s.PurgedAt), CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt,
	}
}

// SourceFilter narrows the list.
type SourceFilter struct {
	State  string `query:"state" enum:"proposed,approved,refused,withdrawn"`
	Search string `query:"search" maxLength:"100" doc:"Part of the slug or the name."`
}

// Sources lists them by name.
func (s *Service) Sources(ctx context.Context, page pagination.Query, f SourceFilter) ([]SourceView, int64, error) {
	rows, err := s.q.ListSources(ctx, sqlcdb.ListSourcesParams{
		State: staff.TextOrNil(f.State), Search: staff.TextOrNil(f.Search), PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, sourceView, func(r sqlcdb.ListSourcesRow) int64 { return r.Total })
	return items, total, err
}

// Source is one of them.
func (s *Service) Source(ctx context.Context, id uuid.UUID) (SourceView, error) {
	rows, err := s.q.ListSources(ctx, sqlcdb.ListSourcesParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errSourceNotFound)
	if err != nil {
		return SourceView{}, err
	}
	return sourceView(row), nil
}

// siteOf reads the address of a Source, which listeners get as a link, and writes it down as it
// was understood. Browsers and Go do not agree about every odd address, so none is taken.
func siteOf(s string) (string, error) {
	wrong := httperr.Invalid("url", "a web address is needed, such as https://example.org")
	u, err := url.Parse(strings.TrimSpace(s))
	if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.User != nil {
		return "", wrong
	}
	if host, err := idna.Lookup.ToASCII(u.Hostname()); err != nil || host == "" {
		return "", wrong
	}
	return u.String(), nil
}

// CreateSource adds one, as a proposal.
func (s *Service) CreateSource(ctx context.Context, who audit.Actor, req CreateSourceRequest) (SourceView, error) {
	site, err := siteOf(req.URL)
	if err != nil {
		return SourceView{}, err
	}
	p := sqlcdb.CreateSourceParams{Slug: req.Slug, Kind: req.Kind, Url: site}
	staff.Put(&p.Name, &req.Name)
	staff.Put(&p.Description, &req.Description)
	var id uuid.UUID
	err = s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		row, err := tx.CreateSource(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		return staff.Changed("source.create", "source", id, nil, row)
	})
	if err != nil {
		return SourceView{}, err
	}
	return s.Source(ctx, id)
}

// UpdateSource changes what is said about it. What was decided stays.
func (s *Service) UpdateSource(ctx context.Context, who audit.Actor, id uuid.UUID, req UpdateSourceRequest) (SourceView, error) {
	return s.changeSource(ctx, who, id, "source.update", func(tx db.Tx, row sqlcdb.Source) (sqlcdb.Source, error) {
		staff.Put(&row.Name, req.Name)
		staff.Put(&row.Kind, req.Kind)
		if req.URL != nil {
			site, err := siteOf(*req.URL)
			if err != nil {
				return row, err
			}
			row.Url = site
		}
		staff.Put(&row.Description, req.Description)
		return tx.UpdateSource(ctx, sqlcdb.UpdateSourceParams{ID: id, Name: row.Name, Kind: row.Kind, Url: row.Url, Description: row.Description})
	})
}

// ApproveSource is the only way to the state in which something can be shown (SRC-2).
func (s *Service) ApproveSource(ctx context.Context, who audit.Actor, id uuid.UUID, req ApproveSourceRequest) (SourceView, error) {
	return s.changeSource(ctx, who, id, "source.approve", func(tx db.Tx, row sqlcdb.Source) (sqlcdb.Source, error) {
		if row.State == approved {
			return row, staff.StateConflict("a Source", row.State)
		}
		var met []string
		var unmet []httperr.FieldProblem
		for _, c := range req.Criteria.all() {
			if c.met {
				met = append(met, c.name)
			} else {
				unmet = append(unmet, httperr.FieldProblem{Location: "body.criteria." + c.name, Message: c.unmet})
			}
		}
		if row.Description == "" {
			unmet = append(unmet, httperr.FieldProblem{Location: "description", Message: "its own description of its approach is missing"})
		}
		if len(unmet) > 0 {
			return row, &httperr.E{
				Status: http.StatusUnprocessableEntity, Code: "criteria_not_met",
				Message: "this Source cannot be approved", Details: unmet,
			}
		}
		return s.decide(ctx, tx, who, row, approved, met, req.Reason)
	})
}

// RefuseSource is for what we do not accept (SRC-3).
func (s *Service) RefuseSource(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) (SourceView, error) {
	return s.changeSource(ctx, who, id, "source.refuse", func(tx db.Tx, row sqlcdb.Source) (sqlcdb.Source, error) {
		if row.State != proposed {
			return row, staff.StateConflict("a Source", row.State)
		}
		return s.decide(ctx, tx, who, row, refused, nil, reason)
	})
}

// WithdrawSource takes all of it out at once: the rights holder declined, or its terms ended
// (SRC-10, SRC-19).
func (s *Service) WithdrawSource(ctx context.Context, who audit.Actor, id uuid.UUID, reason string) (SourceView, error) {
	return s.changeSource(ctx, who, id, "source.withdraw", func(tx db.Tx, row sqlcdb.Source) (sqlcdb.Source, error) {
		if row.State != proposed && row.State != approved {
			return row, staff.StateConflict("a Source", row.State)
		}
		return s.decide(ctx, tx, who, row, withdrawn, row.Criteria, reason)
	})
}

func (s *Service) decide(ctx context.Context, tx db.Tx, who audit.Actor, row sqlcdb.Source, state string, met []string, reason string) (sqlcdb.Source, error) {
	p := sqlcdb.DecideSourceParams{ID: row.ID, State: state, Criteria: met, DecidedBy: staff.ActorID(who)}
	if p.Criteria == nil {
		p.Criteria = []string{}
	}
	staff.Put(&p.Reason, &reason)
	return tx.DecideSource(ctx, p)
}

func (s *Service) changeSource(ctx context.Context, who audit.Actor, id uuid.UUID, action string,
	edit func(db.Tx, sqlcdb.Source) (sqlcdb.Source, error),
) (SourceView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		before, err := tx.LockSource(ctx, id)
		if before, err = staff.Held(before, err, errSourceNotFound); err != nil {
			return nil, err
		}
		after, err := edit(tx, before)
		if err != nil {
			return nil, err
		}
		return staff.Changed(action, "source", id, before, after)
	})
	if err != nil {
		return SourceView{}, err
	}
	return s.Source(ctx, id)
}

// openSource holds the row of a Source for a write to what hangs on it, and refuses when a
// purge was asked for. Whoever brings a text or a recording calls this first, too, and stores
// the file while the row is held: else it could come after the purge has looked.
func openSource(ctx context.Context, tx db.Tx, id uuid.UUID, missing error) error {
	_, err := lockOpen(ctx, tx, id, missing)
	return err
}

func lockOpen(ctx context.Context, tx db.Tx, id uuid.UUID, missing error) (sqlcdb.Source, error) {
	row, err := tx.LockSource(ctx, id)
	if row, err = staff.Held(row, err, missing); err != nil {
		return row, err
	}
	if row.PurgeAskedAt.Valid {
		return row, errPurged
	}
	return row, nil
}

// OpenSources is openSource for what hangs on several, as a recording does whose text is of
// another publisher. They are held in one order, so that no two wait for each other.
func OpenSources(ctx context.Context, tx db.Tx, missing error, ids ...uuid.UUID) error {
	return openInOrder(ctx, tx, missing, ids, false)
}

// SourcesToTakeFrom is OpenSources for whoever brings a text or a recording: nothing is taken
// from a Source that was refused or withdrawn.
func SourcesToTakeFrom(ctx context.Context, tx db.Tx, missing error, ids ...uuid.UUID) error {
	return openInOrder(ctx, tx, missing, ids, true)
}

func openInOrder(ctx context.Context, tx db.Tx, missing error, ids []uuid.UUID, toTake bool) error {
	ids = slices.SortedFunc(slices.Values(ids), func(a, b uuid.UUID) int { return bytes.Compare(a[:], b[:]) })
	for _, id := range slices.Compact(ids) {
		row, err := lockOpen(ctx, tx, id, missing)
		if err != nil {
			return err
		}
		if toTake && (row.State == refused || row.State == withdrawn) {
			return staff.StateConflict("a Source", row.State)
		}
	}
	return nil
}

// IsPurged says that a write failed because the Source is being purged.
func IsPurged(err error) bool { return errors.Is(err, errPurged) }
