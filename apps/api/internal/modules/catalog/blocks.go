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
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
)

// CreateCountryBlockRequest keeps a Source, an Edition or a Reciter out of a country (SRC-8).
type CreateCountryBlockRequest struct {
	SourceID  *uuid.UUID `json:"source_id,omitempty" format:"uuid" doc:"All of a Source. Name this, edition_id or reciter_id."`
	EditionID *uuid.UUID `json:"edition_id,omitempty" format:"uuid"`
	ReciterID *uuid.UUID `json:"reciter_id,omitempty" format:"uuid"`
	Country   string     `json:"country" pattern:"^[A-Z]{2}$" example:"GB" doc:"ISO 3166-1."`
	Reason    string     `json:"reason" minLength:"1" maxLength:"2000" doc:"The law or the licence. Only staff see it."`
}

// CountryBlockView is a block as staff see it.
type CountryBlockView struct {
	ID            uuid.UUID  `json:"id" format:"uuid"`
	SourceID      *uuid.UUID `json:"source_id" format:"uuid"`
	EditionID     *uuid.UUID `json:"edition_id" format:"uuid"`
	ReciterID     *uuid.UUID `json:"reciter_id" format:"uuid"`
	Country       string     `json:"country"`
	Reason        string     `json:"reason"`
	CreatedBy     *uuid.UUID `json:"created_by" format:"uuid"`
	CreatedByName *string    `json:"created_by_name"`
	CreatedAt     time.Time  `json:"created_at"`
}

func countryBlockView(r sqlcdb.ListCountryBlocksRow) CountryBlockView {
	b := r.CountryBlock
	return CountryBlockView{
		ID: b.ID, SourceID: staff.IDOrNil(b.SourceID), EditionID: staff.IDOrNil(b.EditionID), ReciterID: staff.IDOrNil(b.ReciterID), Country: b.Country, Reason: b.Reason,
		CreatedBy: staff.IDOrNil(b.CreatedBy), CreatedByName: r.CreatedByName, CreatedAt: b.CreatedAt,
	}
}

// CountryBlockFilter narrows the list.
type CountryBlockFilter struct {
	SourceID  param.ID `query:"source_id" format:"uuid" doc:"Blocks of the Source itself, without those of its Editions and Reciters."`
	EditionID param.ID `query:"edition_id" format:"uuid"`
	ReciterID param.ID `query:"reciter_id" format:"uuid"`
	Country   string   `query:"country" pattern:"^[A-Z]{2}$"`
}

// CountryBlocks lists them by country.
func (s *Service) CountryBlocks(ctx context.Context, page pagination.Query, f CountryBlockFilter) ([]CountryBlockView, int64, error) {
	rows, err := s.q.ListCountryBlocks(ctx, sqlcdb.ListCountryBlocksParams{
		SourceID: staff.OrNull(f.SourceID.Ptr()), EditionID: staff.OrNull(f.EditionID.Ptr()), ReciterID: staff.OrNull(f.ReciterID.Ptr()), Country: staff.TextOrNil(f.Country),
		PageLimit: int32(page.Limit), PageOffset: int32(page.Offset),
	})
	items, total := staff.Viewed(rows, countryBlockView, func(r sqlcdb.ListCountryBlocksRow) int64 { return r.Total })
	return items, total, err
}

// BlockCountry adds a block. It holds from the next request on.
func (s *Service) BlockCountry(ctx context.Context, who audit.Actor, req CreateCountryBlockRequest) (CountryBlockView, error) {
	p := sqlcdb.CreateCountryBlockParams{
		SourceID: staff.OrNull(req.SourceID), EditionID: staff.OrNull(req.EditionID), ReciterID: staff.OrNull(req.ReciterID), Country: req.Country, CreatedBy: staff.ActorID(who),
	}
	staff.Put(&p.Reason, &req.Reason)
	var id uuid.UUID
	err := s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		if err := openForBlock(ctx, tx, req); err != nil {
			return nil, err
		}
		row, err := tx.CreateCountryBlock(ctx, p)
		if err != nil {
			return nil, err
		}
		id = row.ID
		return staff.Changed("country_block.create", "country_block", id, nil, row)
	})
	if err != nil {
		return CountryBlockView{}, err
	}
	rows, err := s.q.ListCountryBlocks(ctx, sqlcdb.ListCountryBlocksParams{ID: staff.Given(id), PageLimit: 1})
	row, err := staff.Found(rows, err, errBlockNotFound)
	if err != nil {
		return CountryBlockView{}, err
	}
	return countryBlockView(row), nil
}

func openForBlock(ctx context.Context, tx db.Tx, req CreateCountryBlockRequest) error {
	source, missing := req.SourceID, byConstraint["country_blocks_source_id_fkey"]
	if source == nil && req.EditionID != nil {
		missing = byConstraint["country_blocks_edition_id_fkey"]
		of, err := tx.GetEdition(ctx, *req.EditionID)
		if of, err = staff.Held(of, err, missing); err != nil {
			return err
		}
		source = &of.SourceID
	}
	if source == nil && req.ReciterID != nil {
		missing = byConstraint["country_blocks_reciter_id_fkey"]
		of, err := tx.GetReciter(ctx, *req.ReciterID)
		if of, err = staff.Held(of, err, missing); err != nil {
			return err
		}
		source = &of.SourceID
	}
	if source == nil {
		return byConstraint["country_blocks_name_one"]
	}
	return openSource(ctx, tx, *source, missing)
}

// UnblockCountry removes a block. Nothing hangs on one, and the audit log keeps what it said.
func (s *Service) UnblockCountry(ctx context.Context, who audit.Actor, id uuid.UUID) error {
	return s.write(ctx, who, func(tx db.Tx) (*staff.Change, error) {
		row, err := tx.DeleteCountryBlock(ctx, id)
		if row, err = staff.Held(row, err, errBlockNotFound); err != nil {
			return nil, err
		}
		was, err := staff.Difference(nil, row)
		if err != nil {
			return nil, err
		}
		for _, v := range was { // from nothing to something, the other way round
			d := v.(map[string]any)
			d["from"], d["to"] = d["to"], d["from"]
		}
		return &staff.Change{Action: "country_block.delete", Subject: "country_block", ID: id, Changes: was}, nil
	})
}
