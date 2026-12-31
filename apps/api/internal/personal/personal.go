// Package personal is the contract for personal data: every module that keeps something about
// a person says where, hands it out (PRV-2) and deletes it (PRV-5).
//
// A test in internal/app reads the real schema and fails on a place that nobody claims, so a
// new table about people cannot be forgotten.
package personal

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"go.uber.org/fx"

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
	// holds no secret, not even as a hash, and nothing about others but their names.
	Export(ctx context.Context, userID uuid.UUID) (name string, data any, err error)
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

// NewAll is the fx constructor. The account itself comes last, since others find their rows
// through it.
func NewAll(in allIn) *All {
	var first, last []Keeper
	for _, k := range in.Keepers {
		if holds(k, "users") {
			last = append(last, k)
		} else {
			first = append(first, k)
		}
	}
	return &All{keepers: append(first, last...)}
}

func holds(k Keeper, table string) bool {
	for _, p := range k.Places() {
		if p.Table == table {
			return true
		}
	}
	return false
}

// Places are those of all modules.
func (a *All) Places() []Place {
	var places []Place
	for _, k := range a.keepers {
		places = append(places, k.Places()...)
	}
	return places
}

// Export collects what there is about one person.
func (a *All) Export(ctx context.Context, userID uuid.UUID) (map[string]any, error) {
	out := map[string]any{}
	for _, k := range a.keepers {
		name, data, err := k.Export(ctx, userID)
		if err != nil {
			return nil, fmt.Errorf("personal: export %s: %w", name, err)
		}
		if data == nil {
			continue
		}
		if _, taken := out[name]; taken || name == "" {
			return nil, fmt.Errorf("personal: the name %q is empty or taken", name)
		}
		out[name] = data
	}
	return out, nil
}

// Erase deletes one person everywhere in the database, in the caller's transaction. It holds the
// row in users from the start: whoever is just writing something about the person is waited for,
// and whoever comes later finds nobody. Two can still end up waiting for each other, for
// example with somebody who sends to many: call it through db.Again.
func (a *All) Erase(ctx context.Context, tx db.Tx, userID uuid.UUID) error {
	if err := tx.LockUserToErase(ctx, userID); err != nil {
		return fmt.Errorf("personal: lock user: %w", err)
	}
	for _, k := range a.keepers {
		if err := k.Erase(ctx, tx, userID); err != nil {
			return fmt.Errorf("personal: erase: %w", err)
		}
	}
	return nil
}
