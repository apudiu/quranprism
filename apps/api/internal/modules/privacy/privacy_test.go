package privacy

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
)

// languages are those of the interface (accounts.md).
var languages = []string{"en", "fr", "zh-Hans", "fa", "bn"}

func TestEveryLanguageHasAllWords(t *testing.T) {
	parts := partNames("en")
	if len(parts) < 6 {
		t.Fatalf("only %v", parts)
	}
	for _, language := range languages {
		w := readmeWords[language]
		if w.title == "" || !strings.Contains(w.intro, "{date}") || w.password == "" || w.file == "" || w.other == "" || !slices.Equal(partNames(language), parts) {
			t.Errorf("%s: %+v", language, w)
		}
		for _, kind := range []mailKind{leaving, returned, copyReady, copyFailed, goodbye} {
			m, err := post{baseURL: "https://qp.test"}.letter(kind, language, "a@b.test", time.Date(2027, 1, 30, 0, 0, 0, 0, time.UTC))
			if err != nil {
				t.Fatal(err)
			}
			if m.Subject == "" || strings.Contains(m.Subject+m.Text, "{") {
				t.Errorf("%s %s: %q %s", language, kind, m.Subject, m.Text)
			}
			if language != "en" && m.Subject == mailWords["en"][kind].subject {
				t.Errorf("%s %s is in English", language, kind)
			}
			if link := "https://qp.test/" + language + pages[kind]; strings.Contains(m.Text, "https://") != (kind != goodbye) || kind != goodbye && !strings.Contains(m.Text, link+"\n") {
				t.Errorf("%s %s leads elsewhere: %s", language, kind, m.Text)
			}
			dated := kind == leaving || kind == copyReady
			if year := strings.ContainsAny(m.Text, "2۲২"); dated != year {
				t.Errorf("%s %s says the day: %v, want %v", language, kind, year, dated)
			}
		}
	}
	if got := readme("xx", []string{"account", "new"}, time.Date(2027, 1, 30, 0, 0, 0, 0, time.UTC)); !strings.Contains(got, "on 30 January 2027") || !strings.Contains(got, "- new\n  Something else") {
		t.Error(got)
	}
}

func TestWhatOneSeesOfACopy(t *testing.T) {
	now := time.Date(2027, 1, 30, 12, 0, 0, 0, time.UTC)
	ago := func(d time.Duration) time.Time { return now.Add(-d) }
	ready := func(asked time.Duration) sqlcdb.DataExport {
		size := int64(5)
		at := ago(asked - time.Minute)
		return sqlcdb.DataExport{State: "ready", RequestedAt: ago(asked), Bytes: &size,
			ReadyAt:   pgtype.Timestamptz{Time: at, Valid: true},
			ExpiresAt: pgtype.Timestamptz{Time: at.Add(7 * 24 * time.Hour), Valid: true}}
	}
	other := func(state string, asked time.Duration) sqlcdb.DataExport {
		return sqlcdb.DataExport{State: state, RequestedAt: ago(asked)}
	}
	for name, c := range map[string]struct {
		rows               []sqlcdb.DataExport
		state              string
		file, canAsk, next bool
	}{
		"never":               {nil, "none", false, true, false},
		"being made":          {[]sqlcdb.DataExport{other("preparing", time.Hour)}, "preparing", false, false, false},
		"while an older one":  {[]sqlcdb.DataExport{other("preparing", time.Hour), ready(30 * time.Hour)}, "preparing", true, false, false},
		"never came":          {[]sqlcdb.DataExport{other("preparing", 24*time.Hour)}, "failed", false, true, false},
		"failed":              {[]sqlcdb.DataExport{other("failed", time.Hour)}, "failed", false, true, false},
		"ready":               {[]sqlcdb.DataExport{ready(time.Hour)}, "ready", true, false, true},
		"ready since long":    {[]sqlcdb.DataExport{ready(25 * time.Hour)}, "ready", true, true, false},
		"over, not yet gone":  {[]sqlcdb.DataExport{ready(8 * 24 * time.Hour)}, "expired", false, true, false},
		"gone":                {[]sqlcdb.DataExport{other("expired", 8*24*time.Hour)}, "expired", false, true, false},
		"failed after a good": {[]sqlcdb.DataExport{other("failed", time.Hour), ready(30 * time.Hour)}, "failed", true, true, false},
	} {
		v := view(c.rows, now)
		if v.State != c.state || (v.File != nil) != c.file || v.CanAsk != c.canAsk || (v.NextAt != nil) != c.next {
			t.Errorf("%s: %+v", name, v)
		}
	}
}
