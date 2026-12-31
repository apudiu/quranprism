package pagination

import (
	"encoding/base64"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestCursor(t *testing.T) {
	at := time.Date(2026, 12, 31, 23, 59, 59, 123456000, time.UTC)
	want := Cursor{At: at, ID: uuid.New(), Began: at.Add(time.Microsecond)}
	got, err := CursorQuery{Cursor: want.String()}.From()
	if err != nil || !got.At.Equal(want.At) || got.ID != want.ID || !got.Began.Equal(want.Began) {
		t.Errorf("%+v became %+v, %v", want, got, err)
	}
	if c, err := (CursorQuery{}).From(); c != nil || err != nil {
		t.Errorf("no cursor: %v, %v", c, err)
	}
	if c, err := (CursorQuery{Cursor: Cursor{At: at, ID: uuid.New()}.String()}).From(); err != nil || !c.Began.IsZero() {
		t.Errorf("a list that does not say when it began: %+v, %v", c, err)
	}
	encode := base64.RawURLEncoding.EncodeToString
	for name, bad := range map[string]string{
		"no base64": "###", "short": encode(make([]byte, 31)), "long": encode(make([]byte, 33)),
		"began long before Christ": Cursor{At: at, ID: uuid.New(), Began: time.UnixMicro(-1 << 62)}.String(),
		"began in 1970":            Cursor{At: at, ID: uuid.New(), Began: time.UnixMicro(1)}.String(),
		"year 1970":                encode(make([]byte, 32)), "far future": encode([]byte("abcdefghijklmnopqrstuvwxyzabcdef")),
	} {
		if c, err := (CursorQuery{Cursor: bad}).From(); err == nil {
			t.Errorf("%s: %+v", name, c)
		}
	}
}

func TestCut(t *testing.T) {
	at := func(n int) Cursor { return Cursor{At: time.UnixMicro(int64(n))} }
	for name, c := range map[string]struct {
		rows []int
		want int
		next bool
	}{
		"none": {nil, 0, false}, "fewer": {[]int{1}, 1, false}, "exactly": {[]int{1, 2}, 2, false}, "more": {[]int{1, 2, 3}, 2, true},
	} {
		p := Cut(2, c.rows, at)
		if p.Items == nil || len(p.Items) != c.want || (p.NextCursor != nil) != c.next {
			t.Errorf("%s: %+v", name, p)
		}
		if c.next && *p.NextCursor != at(2).String() {
			t.Errorf("%s: goes on behind another row", name)
		}
	}
}
