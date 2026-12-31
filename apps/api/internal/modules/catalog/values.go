package catalog

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// difference is what the audit log keeps: each column that has another value than before,
// as {"from": …, "to": …}. Without before, everything that has a value is new.
func difference(before, after any) (map[string]any, error) {
	from, err := columns(before)
	if err != nil {
		return nil, err
	}
	to, err := columns(after)
	if err != nil {
		return nil, err
	}
	out := map[string]any{}
	for name, now := range to {
		was := from[name]
		if name == "id" || name == "created_at" || name == "updated_at" || reflect.DeepEqual(was, now) || before == nil && empty(now) {
			continue
		}
		out[name] = map[string]any{"from": was, "to": now}
	}
	return out, nil
}

// columns are those of a row, by the names they have in the database.
func columns(row any) (map[string]any, error) {
	raw, err := json.Marshal(row)
	if err != nil {
		return nil, fmt.Errorf("catalog: columns: %w", err)
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("catalog: columns: %w", err)
	}
	return out, nil
}

func empty(v any) bool {
	list, isList := v.([]any)
	return v == nil || v == "" || isList && len(list) == 0
}

// changed is the change from one row to another, or nil when they are the same.
func changed(action, subject string, id uuid.UUID, before, after any) (*change, error) {
	d, err := difference(before, after)
	if err != nil || len(d) == 0 {
		return nil, err
	}
	return &change{action: action, subject: subject, id: id, changes: d}, nil
}

// put sets a text to what was sent, if it was, without blanks around it.
func put(to *string, sent *string) {
	if sent != nil {
		*to = strings.TrimSpace(*sent)
	}
}

func actorID(who audit.Actor) pgtype.UUID {
	return orNull(who.UserID)
}

// given is an id that is there, whatever it is: also one that nothing has, such as uuid.Nil.
func given(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

// orNull is a filter or a field that may be absent.
func orNull(id *uuid.UUID) pgtype.UUID {
	if id == nil {
		return pgtype.UUID{}
	}
	return given(*id)
}

func idOrNil(id pgtype.UUID) *uuid.UUID {
	if !id.Valid {
		return nil
	}
	return (*uuid.UUID)(&id.Bytes)
}

func timeOrNil(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}

// textOrNil makes an empty filter to none.
func textOrNil(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// yesOrNo is a filter that may be absent.
func yesOrNo(s string) *bool {
	if s == "" {
		return nil
	}
	yes := s == "true"
	return &yes
}

// found takes that single row, or answers with the 404.
func found[T any](rows []T, err error, missing error) (T, error) {
	var none T
	if err != nil {
		return none, err
	}
	if len(rows) == 0 {
		return none, missing
	}
	return rows[0], nil
}

// held is the answer to a lock: a row that is not there is a 404.
func held[T any](row T, err error, missing error) (T, error) {
	if db.IsNoRows(err) {
		return row, missing
	}
	if err != nil {
		return row, fmt.Errorf("catalog: lock: %w", err)
	}
	return row, nil
}

// viewed turns the rows of one page into what is sent.
func viewed[Row, View any](rows []Row, view func(Row) View, total func(Row) int64) ([]View, int64) {
	out := make([]View, len(rows))
	var n int64
	for i, r := range rows {
		out[i], n = view(r), total(r)
	}
	return out, n
}
