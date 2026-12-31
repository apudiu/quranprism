package privacy

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// personalData: that somebody asked for a copy is about them too. The files themselves are
// removed by whoever erases (erase.go), since no transaction holds them.
type personalData struct{}

func newPersonalData() personalData { return personalData{} }

func (personalData) Places() []personal.Place {
	return []personal.Place{
		{Table: "data_exports", Column: "user_id", Fate: personal.Goes},
		{Table: "erasures", Column: "user_id", Fate: personal.Passes},
		{Table: "erasures", Column: "email", Fate: personal.Passes},
		{Table: "erasures", Column: "export_ids", Fate: personal.Passes},
	}
}

func (personalData) Export(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) (string, any, error) {
	const name = "data_requests"
	rows, err := q.ListDataExportsOfUser(ctx, id)
	if err != nil {
		return name, nil, fmt.Errorf("privacy: export: %w", err)
	}
	type request struct {
		RequestedAt time.Time  `json:"requested_at"`
		State       string     `json:"state"`
		ReadyAt     *time.Time `json:"ready_at,omitempty"`
	}
	out := make([]request, len(rows))
	for i, r := range rows {
		out[i] = request{RequestedAt: r.RequestedAt, State: r.State, ReadyAt: timeOrNil(r.ReadyAt)}
	}
	return name, out, nil
}

func (personalData) Erase(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	if err := tx.DeleteDataExportsOfUser(ctx, id); err != nil {
		return fmt.Errorf("privacy: erase: %w", err)
	}
	return nil
}
