package staff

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
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// Difference is what the audit log keeps: each column that has another value than before,
// as {"from": …, "to": …}. Without before, everything that has a value is new.
func Difference(before, after any) (map[string]any, error) {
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
		return nil, fmt.Errorf("staff: columns: %w", err)
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("staff: columns: %w", err)
	}
	return out, nil
}

func empty(v any) bool {
	list, isList := v.([]any)
	return v == nil || v == "" || isList && len(list) == 0
}

// Changed is the change from one row to another, or nil when they are the same.
func Changed(action, subject string, id uuid.UUID, before, after any) (*Change, error) {
	d, err := Difference(before, after)
	if err != nil || len(d) == 0 {
		return nil, err
	}
	return &Change{Action: action, Subject: subject, ID: id, Changes: d}, nil
}

// Put sets a text to what was sent, if it was, without blanks around it.
func Put(to *string, sent *string) {
	if sent != nil {
		*to = strings.TrimSpace(*sent)
	}
}

func ActorID(who audit.Actor) pgtype.UUID {
	return OrNull(who.UserID)
}

// Given is an id that is there, whatever it is: also one that nothing has, such as uuid.Nil.
func Given(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }

// OrNull is a filter or a field that may be absent.
func OrNull(id *uuid.UUID) pgtype.UUID {
	if id == nil {
		return pgtype.UUID{}
	}
	return Given(*id)
}

func IDOrNil(id pgtype.UUID) *uuid.UUID {
	if !id.Valid {
		return nil
	}
	return (*uuid.UUID)(&id.Bytes)
}

func TimeOrNil(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}

// TextOrNil makes an empty filter to none.
func TextOrNil(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// YesOrNo is a filter that may be absent.
func YesOrNo(s string) *bool {
	if s == "" {
		return nil
	}
	yes := s == "true"
	return &yes
}

// Found takes that single row, or answers with the 404.
func Found[T any](rows []T, err error, missing error) (T, error) {
	var none T
	if err != nil {
		return none, err
	}
	if len(rows) == 0 {
		return none, missing
	}
	return rows[0], nil
}

// Held is the answer to a lock: a row that is not there is a 404.
func Held[T any](row T, err error, missing error) (T, error) {
	if db.IsNoRows(err) {
		return row, missing
	}
	if err != nil {
		return row, fmt.Errorf("staff: lock: %w", err)
	}
	return row, nil
}

// Viewed turns the rows of one page into what is sent.
func Viewed[Row, View any](rows []Row, view func(Row) View, total func(Row) int64) ([]View, int64) {
	out := make([]View, len(rows))
	var n int64
	for i, r := range rows {
		out[i], n = view(r), total(r)
	}
	return out, n
}

func DayOrNil(d pgtype.Date) *string {
	if !d.Valid {
		return nil
	}
	day := d.Time.Format(time.DateOnly)
	return &day
}

func DayOf(field, s string) (pgtype.Date, error) {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil || t.Year() < 1000 {
		return pgtype.Date{}, httperr.Invalid(field, "a day is needed, such as 2026-12-31")
	}
	return pgtype.Date{Time: t, Valid: true}, nil
}

// PastDay is a day that has been, or has begun somewhere on the Earth.
func PastDay(field, s string) (pgtype.Date, error) {
	day, err := DayOf(field, s)
	if err == nil && day.Time.After(time.Now().AddDate(0, 0, 1)) {
		err = httperr.Invalid(field, "this day has not been yet")
	}
	return day, err
}
