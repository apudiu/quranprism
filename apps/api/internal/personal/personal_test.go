package personal

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

type keeper struct {
	name string
	data any
	err  error
}

func (keeper) Places() []Place { return nil }
func (k keeper) Export(context.Context, *sqlcdb.Queries, uuid.UUID) (string, any, error) {
	return k.name, k.data, k.err
}
func (keeper) Erase(context.Context, db.Tx, uuid.UUID) error { return nil }

func TestWritingAnExport(t *testing.T) {
	numbers := func(n int) List {
		return Paged(func(limit, offset int32) ([]int, error) {
			var out []int
			for i := int(offset); i < min(n, int(offset+limit)); i++ {
				out = append(out, i)
			}
			return out, nil
		})
	}
	var b strings.Builder
	parts, err := (&All{keepers: []Keeper{
		keeper{"account", map[string]any{"name": "<b> & \u2028", "none": numbers(0)}, nil}, keeper{name: "left out"},
		keeper{"long", map[string]any{"z": 1, "numbers": numbers(2*pageOfList + 1), "whole": numbers(pageOfList)}, nil}, keeper{"list", []string{}, nil},
	}}).Export(t.Context(), nil, uuid.New(), &b)
	if err != nil || strings.Join(parts, " ") != "account long list" {
		t.Fatalf("%v, %v", parts, err)
	}
	var out struct {
		Account struct {
			Name string
			None []int
		}
		Long struct{ Numbers, Whole []int }
		List []string
	}
	if err := json.Unmarshal([]byte(b.String()), &out); err != nil {
		t.Fatalf("%v in %s", err, b.String())
	}
	if out.Account.Name != "<b> & \u2028" || out.Account.None == nil || out.List == nil || len(out.Long.Whole) != pageOfList || len(out.Long.Numbers) != 2*pageOfList+1 {
		t.Errorf("%+v", out)
	}
	for i, n := range out.Long.Numbers {
		if i != n {
			t.Fatalf("number %d is %d", i, n)
		}
	}
	if !strings.Contains(b.String(), "<b> &") {
		t.Error("people cannot read it")
	}
}

type full struct{ err error }

func (f full) Write([]byte) (int, error) { return 0, f.err }

func TestAnExportThatFails(t *testing.T) {
	broken := errors.New("broken")
	long := Paged(func(limit, _ int32) ([]string, error) { return make([]string, limit), nil }) // has no end
	for name, c := range map[string]struct {
		all []Keeper
		to  error
	}{
		"a keeper":       {[]Keeper{keeper{name: "a", err: broken}}, nil},
		"a page":         {[]Keeper{keeper{"a", Paged(func(int32, int32) ([]int, error) { return nil, broken }), nil}}, nil},
		"the disk":       {[]Keeper{keeper{"a", long, nil}}, broken},
		"the disk, late": {[]Keeper{keeper{"a", 1, nil}}, broken},
	} {
		to := full{c.to}
		var err error
		if c.to == nil {
			_, err = (&All{keepers: c.all}).Export(t.Context(), nil, uuid.New(), &strings.Builder{})
		} else {
			_, err = (&All{keepers: c.all}).Export(t.Context(), nil, uuid.New(), to)
		}
		if !errors.Is(err, broken) {
			t.Errorf("%s: %v", name, err)
		}
	}
	for _, name := range []string{"", "a"} {
		if _, err := (&All{keepers: []Keeper{keeper{"a", 1, nil}, keeper{name, 1, nil}}}).Export(t.Context(), nil, uuid.New(), &strings.Builder{}); err == nil {
			t.Errorf("%q as the second name is taken", name)
		}
	}
}
