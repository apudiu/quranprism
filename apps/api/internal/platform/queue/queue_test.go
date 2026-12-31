package queue

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/riverqueue/river"
)

func TestDailyAt(t *testing.T) {
	dhaka := time.FixedZone("+06", 6*60*60)
	for now, want := range map[time.Time]time.Time{
		time.Date(2026, 12, 31, 2, 59, 59, 0, time.UTC): time.Date(2026, 12, 31, 3, 0, 0, 0, time.UTC),
		time.Date(2026, 12, 31, 3, 0, 0, 0, time.UTC):   time.Date(2027, 1, 1, 3, 0, 0, 0, time.UTC),
		time.Date(2027, 1, 1, 4, 0, 0, 0, dhaka):        time.Date(2027, 1, 1, 3, 0, 0, 0, time.UTC),
	} {
		if got := dailyAt(3).Next(now); !got.Equal(want) {
			t.Errorf("after %s: %s, want %s", now, got, want)
		}
	}
}

func TestErrorsNameNobody(t *testing.T) {
	const id = "5ef3ad5d-3a3a-492a-a901-adb8adc100a4"
	for text, want := range map[string]string{
		"storage: list exports/" + id + "/: 503":        "storage: list exports/(…)/: 503",
		"mail: 550 <amina.k+x@b.test>: no such mailbox": "mail: 550 <(…)>: no such mailbox",
		"to=amina@b.test, " + strings.ToUpper(id):       "to=(…), (…)",
		"a plain error": "a plain error",
	} {
		snooze := river.JobSnooze(time.Minute)
		err := (&discreet{}).Work(t.Context(), nil, func(context.Context) error { return fmt.Errorf("%s%w", text, hidden{snooze}) })
		if err.Error() != want {
			t.Errorf("%q, want %q", err, want)
		}
		if !errors.Is(err, snooze) {
			t.Errorf("%q: River does not see any more what it is", err)
		}
	}
	if err := (&discreet{}).Work(t.Context(), nil, func(context.Context) error { return nil }); err != nil {
		t.Error(err)
	}
}

type hidden struct{ error }

func (hidden) Error() string   { return "" }
func (h hidden) Unwrap() error { return h.error }
