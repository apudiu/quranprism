package pagination

import (
	"encoding/base64"
	"encoding/binary"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// CursorQuery is embedded in the input of a list that grows at its beginning while somebody
// pages through it, where an offset would show a row twice.
type CursorQuery struct {
	Limit  int    `query:"limit" default:"20" minimum:"1" maximum:"100" doc:"How many items to return."`
	Cursor string `query:"cursor" maxLength:"100" doc:"The next_cursor of the page before. Leave it out for the first page."`
}

// CursorPage is one page of such a list.
type CursorPage[T any] struct {
	Items      []T     `json:"items"`
	NextCursor *string `json:"next_cursor,omitempty" doc:"Where the next page begins. Absent on the last page."`
}

// Cursor is the last row of a page. It says where to go on and never whose rows: that is up to
// the query, so a cursor of somebody else opens nothing.
type Cursor struct {
	At time.Time
	ID uuid.UUID
	// Began is for lists whose rows move: the newest time on the first page. Else it is zero.
	Began time.Time
}

const cursorBytes = 16 + 8 + 8

// The times that a row of ours can have. PostgreSQL refuses some of the others.
var firstTime, lastTime = time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC), time.Date(2200, 1, 1, 0, 0, 0, 0, time.UTC)

// String is what a client gets: opaque, and safe in an address.
func (c Cursor) String() string {
	b := make([]byte, 0, cursorBytes)
	b = append(b, c.ID[:]...)
	b = binary.BigEndian.AppendUint64(b, uint64(c.At.UnixMicro()))
	b = binary.BigEndian.AppendUint64(b, uint64(c.Began.UnixMicro()))
	return base64.RawURLEncoding.EncodeToString(b)
}

// From reads the cursor of a query. It is nil for the first page.
func (q CursorQuery) From() (*Cursor, error) {
	if q.Cursor == "" {
		return nil, nil
	}
	b, err := base64.RawURLEncoding.DecodeString(q.Cursor)
	if err != nil || len(b) != cursorBytes {
		return nil, errCursor
	}
	c := &Cursor{
		ID:    uuid.UUID(b[:16]),
		At:    time.UnixMicro(int64(binary.BigEndian.Uint64(b[16:]))),
		Began: time.UnixMicro(int64(binary.BigEndian.Uint64(b[24:]))),
	}
	if c.At.Before(firstTime) || c.At.After(lastTime) || !c.Began.IsZero() && (c.Began.Before(firstTime) || c.Began.After(lastTime)) {
		return nil, errCursor
	}
	return c, nil
}

var errCursor = &httperr.E{
	Status: http.StatusUnprocessableEntity, Code: "invalid_cursor",
	Message: "this is no cursor of ours; begin with the first page", Field: "query.cursor",
}

// Cut makes a page of rows that were read with one more than the limit, which only shows
// that there is a next page.
func Cut[T any](limit int, items []T, cursor func(last T) Cursor) CursorPage[T] {
	if len(items) <= limit {
		if items == nil {
			items = []T{}
		}
		return CursorPage[T]{Items: items}
	}
	items = items[:limit]
	next := cursor(items[limit-1]).String()
	return CursorPage[T]{Items: items, NextCursor: &next}
}
