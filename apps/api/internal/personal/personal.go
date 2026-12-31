// Package personal is the contract for personal data: every module that keeps something about
// a person says where, hands it out (PRV-2) and deletes it (PRV-5), and says how long it is
// kept at most (terms.go). What is done with all of it is in modules/privacy.
//
// A test in internal/app reads the real schema and fails on a place that nobody claims, so a
// new table about people cannot be forgotten.
package personal

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"slices"

	"github.com/google/uuid"
	"go.uber.org/fx"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// Fate is what becomes of a row when the person is erased.
type Fate string

const (
	// Goes with the person. A foreign key to users says ON DELETE CASCADE.
	Goes Fate = "goes"
	// Stays without the person, because it belongs to others as well or proves what was done.
	// A foreign key to users says ON DELETE SET NULL.
	Stays Fate = "stays"
	// Passes: the row is about somebody who is already erased, and there only until the rest
	// of the erasing is done.
	Passes Fate = "passes"
)

// Place is a column that leads to a person: by the id, or by the address.
type Place struct {
	Table, Column string
	Fate          Fate
}

// Keeper is a module that keeps something about people.
type Keeper interface {
	Places() []Place
	// Export is what the person gets to see, under a name of its own. Nil data is left out. It
	// holds no secret, not even as a hash, and nothing about others but their names. It reads
	// with q and nothing else, which sees one moment. What may be long is a List.
	Export(ctx context.Context, q *sqlcdb.Queries, userID uuid.UUID) (name string, data any, err error)
	// Erase does it by itself and does not rely on ON DELETE, which is the second net. The row
	// in users is still there: the address can be looked up.
	Erase(ctx context.Context, tx db.Tx, userID uuid.UUID) error
}

// Provide puts a Keeper into the group that All is made of.
func Provide(constructor any) fx.Option {
	return fx.Provide(fx.Annotate(constructor, fx.As(new(Keeper)), fx.ResultTags(`group:"personal_data"`)))
}

// Module provides All.
var Module = fx.Module("personal", fx.Provide(NewAll))

// All is everything that is kept about people.
type All struct{ keepers []Keeper }

type allIn struct {
	fx.In
	Keepers []Keeper `group:"personal_data"`
}

// NewAll is the fx constructor. fx gives the modules in any order. The account itself comes
// last, since others find their rows through it, and what tells who was staff right before it.
func NewAll(in allIn) *All {
	keepers := slices.Clone(in.Keepers)
	slices.SortStableFunc(keepers, func(a, b Keeper) int { return turn(a) - turn(b) })
	return &All{keepers: keepers}
}

func turn(k Keeper) int {
	turn := 0
	for _, p := range k.Places() {
		switch p.Table {
		case "users":
			return 2
		case "audit_log", "group_user":
			turn = 1
		}
	}
	return turn
}

// Places are those of all modules.
func (a *All) Places() []Place {
	var places []Place
	for _, k := range a.keepers {
		places = append(places, k.Places()...)
	}
	return places
}

// Export writes what there is about one person as one JSON object, and names its parts. The
// queries of a db.Snapshot make all parts tell of the same moment.
func (a *All) Export(ctx context.Context, q *sqlcdb.Queries, userID uuid.UUID, to io.Writer) (parts []string, err error) {
	w := bufio.NewWriter(to)
	_, _ = w.WriteString("{") // a bufio.Writer keeps its first error until Flush
	for _, k := range a.keepers {
		name, data, err := k.Export(ctx, q, userID)
		if err != nil {
			return nil, fmt.Errorf("personal: export %s: %w", name, err)
		}
		if data == nil {
			continue
		}
		if slices.Contains(parts, name) || name == "" {
			return nil, fmt.Errorf("personal: the name %q is empty or taken", name)
		}
		if len(parts) > 0 {
			_, _ = w.WriteString(",")
		}
		if err := writeMember(w, name, data, indent); err != nil {
			return nil, fmt.Errorf("personal: export %s: %w", name, err)
		}
		parts = append(parts, name)
	}
	_, _ = w.WriteString("\n}\n")
	if err := w.Flush(); err != nil {
		return nil, fmt.Errorf("personal: export: %w", err)
	}
	return parts, nil
}

// Erase deletes one person everywhere in the database, in the caller's transaction. It holds the
// row in users from the start: whoever is just writing something about the person is waited for,
// and whoever comes later finds nobody. Two can still end up waiting for each other, for
// example with somebody who sends to many: call it through db.Again.
func (a *All) Erase(ctx context.Context, tx db.Tx, userID uuid.UUID) error {
	if _, err := tx.LockUserToErase(ctx, userID); err != nil && !db.IsNoRows(err) {
		return fmt.Errorf("personal: lock user: %w", err)
	}
	if err := tx.SayWhoIsErased(ctx, userID); err != nil {
		return fmt.Errorf("personal: say who is erased: %w", err)
	}
	for _, k := range a.keepers {
		if err := k.Erase(ctx, tx, userID); err != nil {
			return fmt.Errorf("personal: erase: %w", err)
		}
	}
	return nil
}
