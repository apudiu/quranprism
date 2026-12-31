package queue

import (
	"testing"
	"time"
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
