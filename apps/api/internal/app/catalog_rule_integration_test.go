//go:build integration

package app_test

import (
	"cmp"
	"fmt"
	"maps"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"golang.org/x/text/language"

	"github.com/apudiu/quranprism/api/internal/apptest"
)

// These tests write straight into the tables, because the rule has to hold whatever wrote
// them. Everything is about one day.
const day = "2026-06-15"

// record is a permission, for the tests of the rule. Empty countries mean the whole world,
// an empty scope the whole Source.
type record struct {
	id, source, follows     uuid.UUID
	uses, countries         []string
	editions, reciters      []uuid.UUID
	named                   bool // for what is in the scope only, also when that is nothing
	from, until             string
	onlyLatest, isWithdrawn bool
}

func id(u uuid.UUID) *uuid.UUID {
	if u == uuid.Nil {
		return nil
	}
	return &u
}

func add(t *testing.T, a *apptest.App, r record) uuid.UUID {
	t.Helper()
	if r.id == uuid.Nil {
		r.id = uuid.New()
	}
	if r.countries == nil {
		r.countries = []string{}
	}
	var until *string
	if r.until != "" {
		until = &r.until
	}
	whole := !r.named && len(r.editions)+len(r.reciters) == 0
	err := pgx.BeginFunc(t.Context(), a.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `INSERT INTO permission_records (id, source_id, follows_id, uses, whole_source, worldwide, countries, valid_from, valid_until,
			credit, update_duties, only_while_text_is_latest, document_key, document_name, document_type, document_bytes, document_sha256)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8::TEXT::DATE, $9::TEXT::DATE, 'c', '', $10, 'k', 'n', 't', 1, repeat('0', 64))`,
			r.id, r.source, id(r.follows), r.uses, whole, len(r.countries) == 0, r.countries, r.from, until, r.onlyLatest); err != nil {
			return err
		}
		for _, e := range r.editions {
			if _, err := tx.Exec(t.Context(), `INSERT INTO permission_scope (record_id, source_id, edition_id) VALUES ($1, $2, $3)`, r.id, r.source, e); err != nil {
				return err
			}
		}
		for _, c := range r.reciters {
			if _, err := tx.Exec(t.Context(), `INSERT INTO permission_scope (record_id, source_id, reciter_id) VALUES ($1, $2, $3)`, r.id, r.source, c); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if r.isWithdrawn {
		a.Exec(`UPDATE permission_records SET withdrawn_at = NOW(), withdrawn_reason = 'r' WHERE id = $1`, r.id)
	}
	return r.id
}

// aSource is a proposed one with so many Editions.
func aSource(t *testing.T, a *apptest.App, slug string, editions int) (source uuid.UUID, of []uuid.UUID) {
	t.Helper()
	source = uuid.New()
	a.Exec(`INSERT INTO sources (id, slug, name, kind, url) VALUES ($1, $2, 'Example Press', 'publisher', 'https://example.org')`, source, slug)
	translator := uuid.New()
	a.Exec(`INSERT INTO translators (id, language_id, name) SELECT $1, id, $2 FROM languages WHERE tag = 'en'`, translator, "Of "+slug)
	for i := range editions {
		e := uuid.New()
		a.Exec(`INSERT INTO editions (id, slug, translator_id, source_id, title) VALUES ($1, $2, $3, $4, 'T')`, e, fmt.Sprintf("%s-%d", slug, i), translator, source)
		of = append(of, e)
	}
	return source, of
}

// aReciter is a voice that reads this Edition.
func aReciter(a *apptest.App, source, edition uuid.UUID) uuid.UUID {
	r := uuid.New()
	a.Exec(`INSERT INTO reciters (id, slug, language_id, source_id, edition_id, kind, commissioned, reads_added, reads_notes, reads_bismillah)
		SELECT $1::UUID, 'r-' || $1::UUID, id, $2, $3, 'hosted', FALSE, TRUE, FALSE, FALSE FROM languages WHERE tag = 'en'`, r, source, edition)
	return r
}

type question struct {
	use                      string
	source, edition, reciter uuid.UUID
	day                      string
	country                  *string // nil: nobody knows
	latest                   *bool
}

func (q question) ask(t *testing.T, a *apptest.App) (inCountry, anywhere bool) {
	t.Helper()
	err := a.Pool.QueryRow(t.Context(), `SELECT use_covered($1, $2, $3, $4, $5::TEXT::DATE, $6, $7),
		EXISTS (SELECT FROM permissions_for($1, $2, $3, $4, $5::TEXT::DATE, $7))`,
		q.use, q.source, id(q.edition), id(q.reciter), q.day, q.country, q.latest).Scan(&inCountry, &anywhere)
	if err != nil {
		t.Fatal(err) // also when the answer is NULL, which is neither yes nor no
	}
	return inCountry, anywhere
}

func TestAUseIsCoveredOrNot(t *testing.T) {
	a := apptest.Start(t)
	yes, no := true, false
	fr, gb := "FR", "GB"
	n := 0
	for name, c := range map[string]struct {
		records func(s uuid.UUID, e []uuid.UUID) []record
		block   string // SQL with $1 the Source, $2 the first Edition, $3 the Reciter
		ask     func(q *question)
		want    bool
		some    bool // whether it is covered in some country, block or not
	}{
		"nothing is written": {},
		"for everything": {
			records: func(uuid.UUID, []uuid.UUID) []record { return []record{{}} }, want: true, some: true,
		},
		"another use": {
			records: func(uuid.UUID, []uuid.UUID) []record {
				return []record{{uses: []string{"recording", "audio_hosting", "audio_streaming", "storage"}}}
			},
		},
		"a use that there is not": {
			records: func(uuid.UUID, []uuid.UUID) []record { return []record{{}} }, ask: func(q *question) { q.use = "text" },
		},
		"the first day":     {records: from(day, ""), want: true, some: true},
		"a day too early":   {records: from("2026-06-16", "")},
		"the last day":      {records: from("2026-01-01", day), want: true, some: true},
		"a day too late":    {records: from("2026-01-01", "2026-06-14")},
		"for just this day": {records: from(day, day), want: true, some: true},
		"withdrawn": {
			records: func(uuid.UUID, []uuid.UUID) []record { return []record{{isWithdrawn: true}} },
		},
		"for this Edition": {
			records: func(_ uuid.UUID, e []uuid.UUID) []record { return []record{{editions: e[:1]}} }, want: true, some: true,
		},
		"for another Edition": {
			records: func(_ uuid.UUID, e []uuid.UUID) []record { return []record{{editions: e[1:]}} },
		},
		"for a scope that names nothing": {
			records: func(uuid.UUID, []uuid.UUID) []record { return []record{{named: true}} },
		},
		"for an Edition, asked about the whole Source": {
			records: func(_ uuid.UUID, e []uuid.UUID) []record { return []record{{editions: e[:1]}} },
			ask:     func(q *question) { q.edition = uuid.Nil },
		},
		"text, by a permission for a voice": {
			records: func(uuid.UUID, []uuid.UUID) []record { return []record{{reciters: []uuid.UUID{reciter}}} },
			ask:     func(q *question) { q.reciter = reciter },
		},
		"a voice, by its own permission": {
			records: func(uuid.UUID, []uuid.UUID) []record {
				return []record{{uses: []string{"audio_hosting"}, reciters: []uuid.UUID{reciter}}}
			},
			ask: func(q *question) { q.use, q.reciter = "audio_hosting", reciter }, want: true, some: true,
		},
		"a voice, by that of another": {
			records: func(uuid.UUID, []uuid.UUID) []record {
				return []record{{uses: []string{"audio_hosting"}, reciters: []uuid.UUID{another}}}
			},
			ask: func(q *question) { q.use, q.reciter = "audio_hosting", reciter },
		},
		"in one of its countries": {
			records: in("DE", "FR"), ask: func(q *question) { q.country = &fr }, want: true, some: true,
		},
		"in another country": {records: in("DE", "FR"), ask: func(q *question) { q.country = &gb }, some: true},
		"two countries by two records": {
			records: func(uuid.UUID, []uuid.UUID) []record {
				return []record{{countries: []string{"DE"}}, {countries: []string{"FR"}}}
			},
			ask: func(q *question) { q.country = &fr }, want: true, some: true,
		},
		"for countries, in one that nobody knows": {records: in("DE", "FR"), ask: func(q *question) { q.country = nil }, some: true},
		"for the world, in a country that nobody knows": {
			records: in(), ask: func(q *question) { q.country = nil }, want: true, some: true,
		},
		"blocked there": {
			records: in(), block: `INSERT INTO country_blocks (source_id, country, reason) SELECT $1, 'FR', 'r' WHERE $2::UUID IS NOT NULL AND $3::UUID IS NOT NULL`,
			ask: func(q *question) { q.country = &fr }, some: true,
		},
		"blocked elsewhere": {
			records: in(), block: `INSERT INTO country_blocks (source_id, country, reason) SELECT $1, 'FR', 'r' WHERE $2::UUID IS NOT NULL AND $3::UUID IS NOT NULL`,
			ask: func(q *question) { q.country = &gb }, want: true, some: true,
		},
		"blocked somewhere, in a country that nobody knows": {
			records: in(), block: `INSERT INTO country_blocks (source_id, country, reason) SELECT $1, 'FR', 'r' WHERE $2::UUID IS NOT NULL AND $3::UUID IS NOT NULL`,
			ask: func(q *question) { q.country = nil }, some: true,
		},
		"the Edition is blocked": {
			records: in(), block: `INSERT INTO country_blocks (edition_id, country, reason) SELECT $2, 'FR', 'r' WHERE $1::UUID IS NOT NULL AND $3::UUID IS NOT NULL`,
			ask: func(q *question) { q.country = &fr }, some: true,
		},
		"another Edition is blocked": {
			records: in(), block: `INSERT INTO country_blocks (edition_id, country, reason) SELECT id, 'FR', 'r' FROM editions WHERE source_id = $1 AND id <> $2 AND $3::UUID IS NOT NULL`,
			ask: func(q *question) { q.country = &fr }, want: true, some: true,
		},
		"the Reciter is blocked": {
			records: func(uuid.UUID, []uuid.UUID) []record { return []record{{uses: []string{"storage"}}} },
			block:   `INSERT INTO country_blocks (reciter_id, country, reason) SELECT $3, 'FR', 'r' WHERE $1::UUID IS NOT NULL AND $2::UUID IS NOT NULL`,
			ask:     func(q *question) { q.use, q.reciter, q.country = "storage", reciter, &fr }, some: true,
		},
		"the next one has begun": {
			records: func(uuid.UUID, []uuid.UUID) []record {
				first := uuid.New()
				return []record{{id: first}, {follows: first, uses: []string{"storage"}, from: day}}
			},
		},
		"the next one begins tomorrow": {
			records: func(uuid.UUID, []uuid.UUID) []record {
				first := uuid.New()
				return []record{{id: first}, {follows: first, uses: []string{"storage"}, from: "2026-06-16"}}
			}, want: true, some: true,
		},
		"the next one was withdrawn": {
			records: func(uuid.UUID, []uuid.UUID) []record {
				first := uuid.New()
				return []record{{id: first}, {follows: first, isWithdrawn: true}}
			},
		},
		"the next one has ended": {
			records: func(uuid.UUID, []uuid.UUID) []record {
				first := uuid.New()
				return []record{{id: first}, {follows: first, from: "2026-02-01", until: "2026-03-01"}}
			},
		},
		"only for the latest text, and it is that": {
			records: latest, ask: func(q *question) { q.latest = &yes }, want: true, some: true,
		},
		"only for the latest text, and it is not":   {records: latest, ask: func(q *question) { q.latest = &no }},
		"only for the latest text, and nobody says": {records: latest, ask: func(q *question) { q.latest = nil }},
		"an older text, where nobody minds": {
			records: in(), ask: func(q *question) { q.latest = &no }, want: true, some: true,
		},
		"of another Source": {
			records: in(), ask: func(q *question) { q.source, q.edition = uuid.New(), uuid.Nil },
		},
		"on no day": {records: in(), ask: func(q *question) { q.day = "" }},
	} {
		n++
		source, editions := aSource(t, a, fmt.Sprintf("s%d", n), 2)
		reciter, another = aReciter(a, source, editions[0]), aReciter(a, source, editions[0])
		if c.records != nil {
			for _, r := range c.records(source, editions) {
				r.source = source
				if r.uses == nil {
					r.uses = []string{"text_display"}
				}
				if r.from == "" {
					r.from = "2026-01-01"
				}
				add(t, a, r)
			}
		}
		if c.block != "" {
			a.Exec(c.block, source, editions[0], reciter)
		}
		q := question{use: "text_display", source: source, edition: editions[0], day: day, country: &gb, latest: &yes}
		if c.ask != nil {
			c.ask(&q)
		}
		if q.day == "" {
			var got bool
			if err := a.Pool.QueryRow(t.Context(), `SELECT use_covered('text_display', $1, $2, NULL, NULL, 'GB', TRUE)`, source, editions[0]).Scan(&got); err != nil || got {
				t.Errorf("%s: %v, %v", name, got, err)
			}
			continue
		}
		if got, some := q.ask(t, a); got != c.want || some != c.some {
			t.Errorf("%s: covered %v and somewhere %v, want %v and %v", name, got, some, c.want, c.some)
		}
		a.Exec(`DELETE FROM country_blocks`)
	}
	// Several spellings of "nobody knows", and what is no country.
	source, editions := aSource(t, a, "spelling", 1)
	add(t, a, record{source: source, uses: []string{"text_display"}, from: "2026-01-01"})
	a.Exec(`INSERT INTO country_blocks (source_id, country, reason) VALUES ($1, 'GB', 'r')`, source)
	for _, country := range []string{"XX", "T1", "UK", "gb", "", " GB", "GBR", "ZZ"} {
		q := question{use: "text_display", source: source, edition: editions[0], day: day, country: &country, latest: &yes}
		if got, _ := q.ask(t, a); got {
			t.Errorf("%q counts as a country without a block", country)
		}
	}
}

// The two voices of the Source that a case of TestAUseIsCoveredOrNot is about.
var reciter, another uuid.UUID

func from(first, last string) func(uuid.UUID, []uuid.UUID) []record {
	return func(uuid.UUID, []uuid.UUID) []record { return []record{{from: first, until: last}} }
}

func in(countries ...string) func(uuid.UUID, []uuid.UUID) []record {
	return func(uuid.UUID, []uuid.UUID) []record { return []record{{countries: countries}} }
}

func latest(uuid.UUID, []uuid.UUID) []record { return []record{{onlyLatest: true}} }

func dayAfter(t *testing.T, day string, n int) string {
	t.Helper()
	d, err := time.Parse(time.DateOnly, day)
	if err != nil {
		t.Fatal(err)
	}
	return d.AddDate(0, 0, n).Format(time.DateOnly)
}

type block struct {
	source, edition, reciter uuid.UUID
	country                  string
}

// plainly is the rule once more, slow and in other words: it goes through everything there
// is. Both have to say the same.
func plainly(q question, records []record, blocks []block, countries []string) (inCountry, anywhere bool) {
	known := q.country != nil && slices.Contains(countries, *q.country)
	for _, r := range records {
		if r.isWithdrawn || r.source != q.source || !slices.Contains(r.uses, q.use) {
			continue
		}
		if q.day < r.from || r.until != "" && q.day > r.until { // days as text sort as days do
			continue
		}
		if slices.ContainsFunc(records, func(n record) bool { return n.follows == r.id && n.from <= q.day }) {
			continue
		}
		if r.named {
			byEdition := q.edition != uuid.Nil && slices.Contains(r.editions, q.edition)
			isText := q.use == "text_display" || q.use == "recording"
			byVoice := !isText && q.reciter != uuid.Nil && slices.Contains(r.reciters, q.reciter)
			if !byEdition && !byVoice {
				continue
			}
		}
		if r.onlyLatest && (q.latest == nil || !*q.latest) {
			continue
		}
		anywhere = true
		if len(r.countries) == 0 || known && slices.Contains(r.countries, *q.country) {
			inCountry = true
		}
	}
	for _, b := range blocks {
		mine := b.source != uuid.Nil && b.source == q.source || b.edition != uuid.Nil && b.edition == q.edition || b.reciter != uuid.Nil && b.reciter == q.reciter
		if mine && (!known || b.country == *q.country) {
			inCountry = false
		}
	}
	return inCountry, anywhere
}

func TestTheRuleAgainstAPlainSecondVersion(t *testing.T) {
	a := apptest.Start(t)
	seed := uint64(time.Now().UnixNano())
	t.Logf("seed %d", seed)
	r := rand.New(rand.NewPCG(seed, 1))
	uses := []string{"text_display", "recording", "audio_hosting", "audio_streaming", "storage"}
	some := []string{"DE", "FR", "GB"}
	date := func() string { return inDays(r.IntN(11) - 4) } // around today, for what ends
	pick := func(from []string, most int) []string {
		out := []string{}
		for _, i := range r.Perm(len(from))[:1+r.IntN(most)] {
			out = append(out, from[i])
		}
		return out
	}
	countries := []string{}
	for _, row := range a.Rows(`SELECT unnest(country_codes())`) {
		countries = append(countries, row[0])
	}

	var records []record
	var blocks []block
	var sources []uuid.UUID
	editions, reciters := map[uuid.UUID][]uuid.UUID{}, map[uuid.UUID][]uuid.UUID{}
	for i := range 60 {
		s, e := aSource(t, a, fmt.Sprintf("s%d", i), 3)
		sources, editions[s], reciters[s] = append(sources, s), e, []uuid.UUID{aReciter(a, s, e[0]), aReciter(a, s, e[1])}
		var mine []record
		for range r.IntN(6) {
			n := record{id: uuid.New(), source: s, uses: pick(uses, 3), from: date(), onlyLatest: r.IntN(4) == 0, isWithdrawn: r.IntN(6) == 0}
			if r.IntN(2) == 0 {
				if n.until = date(); n.until < n.from {
					n.from, n.until = n.until, n.from
				}
			}
			if r.IntN(2) == 0 {
				n.countries = pick(some, 2)
			}
			if r.IntN(2) == 0 {
				n.named = true
				if r.IntN(3) > 0 {
					n.editions = e[:1+r.IntN(2)]
				}
				if r.IntN(3) == 0 {
					n.reciters = reciters[s][:1]
				}
			}
			// One that is followed cannot be followed again.
			if len(mine) > 0 && r.IntN(2) == 0 {
				last := mine[len(mine)-1].id
				if !slices.ContainsFunc(mine, func(m record) bool { return m.follows == last }) {
					n.follows = last
				}
			}
			add(t, a, n)
			mine = append(mine, n)
		}
		records = append(records, mine...)
		for _, b := range []block{{source: s}, {edition: e[0]}, {reciter: reciters[s][0]}} {
			if r.IntN(5) == 0 {
				b.country = some[r.IntN(3)]
				a.Exec(`INSERT INTO country_blocks (source_id, edition_id, reciter_id, country, reason) VALUES ($1, $2, $3, $4, 'r')`,
					id(b.source), id(b.edition), id(b.reciter), b.country)
				blocks = append(blocks, b)
			}
		}
	}

	counted := map[string]int{}
	// By chance a catalog can have few of a kind: then more questions are asked.
	enough := func() bool { return min(counted["true true"], counted["false true"], counted["false false"]) >= 300 }
	for n := 0; n < 6000 || !enough() && n < 60000; n++ {
		s := sources[r.IntN(len(sources))]
		q := question{use: uses[r.IntN(5)], source: s, day: date()}
		if i := r.IntN(4); i < 3 {
			q.edition = editions[s][i]
		}
		if i := r.IntN(3); i < 2 {
			q.reciter = reciters[s][i]
		}
		if c := []string{"DE", "FR", "GB", "US", "XX", ""}[r.IntN(6)]; c != "" {
			q.country = &c
		}
		if i := r.IntN(3); i < 2 {
			is := i == 0
			q.latest = &is
		}
		wantIn, wantAny := plainly(q, records, blocks, countries)
		if in, anywhere := q.ask(t, a); in != wantIn || anywhere != wantAny {
			t.Fatalf("seed %d: %+v: %v and %v, want %v and %v", seed, q, in, anywhere, wantIn, wantAny)
		}
		counted[fmt.Sprint(wantIn, wantAny)]++
	}

	// What ends with each record, from today on, against the same second version.
	want := map[string]bool{}
	for _, rec := range records {
		last := rec.until
		for _, n := range records {
			if n.follows != rec.id {
				continue
			}
			if before := dayAfter(t, n.from, -1); last == "" || before < last {
				last = before
			}
		}
		if last == "" || last < inDays(0) || last < rec.from || rec.isWithdrawn {
			continue
		}
		places := []*string{nil}
		if len(rec.countries) > 0 {
			places = nil
			for _, c := range rec.countries {
				places = append(places, &c)
			}
		}
		scopes := [][2]uuid.UUID{{}} // an Edition and a Reciter
		if rec.named {
			scopes = nil
			for _, e := range rec.editions {
				scopes = append(scopes, [2]uuid.UUID{e})
			}
			for _, c := range rec.reciters {
				scopes = append(scopes, [2]uuid.UUID{1: c})
			}
		}
		for _, use := range rec.uses {
			for _, s := range scopes {
				if s[1] != uuid.Nil && (use == "text_display" || use == "recording") {
					continue // it never allowed that
				}
				for _, c := range places {
					q := question{use: use, source: rec.source, edition: s[0], reciter: s[1], day: dayAfter(t, last, 1), country: c, latest: &rec.onlyLatest}
					if goesOn, _ := plainly(q, records, nil, countries); !goesOn {
						want[fmt.Sprint(rec.id, " ", last, " ", use, " ", s[0], " ", s[1], " ", *cmp.Or(c, new("world")))] = true
					}
				}
			}
		}
	}
	got := map[string]bool{}
	for _, row := range a.Rows(`SELECT concat_ws(' ', record_id, last_day, use, COALESCE(edition_id, $$00000000-0000-0000-0000-000000000000$$),
		COALESCE(reciter_id, $$00000000-0000-0000-0000-000000000000$$), COALESCE(country, 'world')) FROM permission_ending`) {
		got[row[0]] = true
	}
	if !maps.Equal(got, want) || len(want) < 20 {
		t.Errorf("seed %d: %d endings, want %d:\n%v\n%v", seed, len(got), len(want), got, want)
	}
	if len(counted) != 3 || !enough() {
		t.Errorf("too much of one kind to say anything: %v", counted)
	}
}

// The rule stands inside of the view that every read goes through, so it must not be called
// once for each row: PostgreSQL has to take it apart.
func TestTheRuleIsFastInAJoin(t *testing.T) {
	a := apptest.Start(t)
	source, _ := aSource(t, a, "many", 1)
	a.Exec(`INSERT INTO editions (slug, translator_id, source_id, title) SELECT 'e-' || n, translator_id, source_id, 'T' FROM editions, generate_series(1, 5000) n`)
	for range 20 {
		add(t, a, record{source: source, uses: []string{"text_display"}, from: "2026-01-01"})
	}
	query := `SELECT COUNT(*) FROM editions e WHERE EXISTS (SELECT FROM permissions_for('text_display', e.source_id, e.id, NULL, catalog_today(), TRUE))`
	var plan strings.Builder
	for _, row := range a.Rows(`EXPLAIN ` + query) {
		plan.WriteString(row[0] + "\n")
	}
	if strings.Contains(plan.String(), "permissions_for") || !strings.Contains(plan.String(), "permission_records") {
		t.Errorf("the function is called for each row:\n%s", plan.String())
	}
	began := time.Now()
	if n := a.Count(query); n != 5001 {
		t.Errorf("%d Editions are covered", n)
	}
	t.Logf("5,001 Editions in %s", time.Since(began))
	began = time.Now()
	a.Count(`SELECT COUNT(*) FROM editions e WHERE use_covered('text_display', e.source_id, e.id, NULL, catalog_today(), 'GB', TRUE)`)
	t.Logf("the same for a country in %s", time.Since(began))
}

// A day is one of UTC, whatever the session is set to. At every hour, one of the two is at
// another day than UTC.
func TestTheDayIsThatOfUTC(t *testing.T) {
	a := apptest.Start(t)
	for _, zone := range []string{"Pacific/Kiritimati", "Etc/GMT+12"} {
		err := pgx.BeginFunc(t.Context(), a.Pool, func(tx pgx.Tx) error {
			if _, err := tx.Exec(t.Context(), `SELECT set_config('TimeZone', $1, TRUE)`, zone); err != nil {
				return err
			}
			var today time.Time
			if err := tx.QueryRow(t.Context(), `SELECT catalog_today()`).Scan(&today); err != nil {
				return err
			}
			if got, now := today.Format(time.DateOnly), time.Now().UTC(); got != now.Format(time.DateOnly) && got != now.Add(-time.Minute).Format(time.DateOnly) {
				t.Errorf("%s: %s", zone, got)
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}

func TestTheCountriesAreThoseOfISO(t *testing.T) {
	a := apptest.Start(t)
	codes := a.Rows(`SELECT unnest(country_codes())`)
	if len(codes) != 250 { // 249, and Kosovo
		t.Errorf("%d countries", len(codes))
	}
	seen := map[string]bool{}
	for _, row := range codes {
		r, err := language.ParseRegion(row[0])
		if err != nil || !r.IsCountry() || r.Canonicalize().String() != row[0] || seen[row[0]] {
			t.Errorf("%s is no country, or there twice", row[0])
		}
		seen[row[0]] = true
	}
	if !seen["GB"] || seen["UK"] || seen["EU"] {
		t.Error("GB has to be there, UK and EU not")
	}
}

// What staff read in the list, and what the rule says, must be the same: today, for every
// record alone.
func TestTheListSaysWhatTheRuleSays(t *testing.T) {
	a := apptest.Start(t)
	on := func(n int) string { return inDays(n) }
	want := map[uuid.UUID]string{}
	n := 0
	put := func(status string, r record) uuid.UUID {
		n++
		r.source, _ = aSource(t, a, fmt.Sprintf("l%d", n), 0)
		r.uses = []string{"storage"}
		id := add(t, a, r)
		want[id] = status
		return id
	}
	// follow adds a record behind another, of the same Source.
	follow := func(status string, old uuid.UUID, r record) {
		r.source, r.follows, r.uses = uuid.MustParse(a.Rows(`SELECT source_id::TEXT FROM permission_records WHERE id = '` + old.String() + `'`)[0][0]), old, []string{"recording"}
		want[add(t, a, r)] = status
	}
	put("in_force", record{from: on(0)})
	put("in_force", record{from: on(-3), until: on(0)})
	put("not_yet", record{from: on(1)})
	put("ended", record{from: on(-3), until: on(-1)})
	put("withdrawn", record{from: on(-3), isWithdrawn: true})
	follow("in_force", put("replaced", record{from: on(-9)}), record{from: on(0)})
	follow("not_yet", put("in_force", record{from: on(-9)}), record{from: on(1)})
	follow("withdrawn", put("replaced", record{from: on(-9)}), record{from: on(-2), isWithdrawn: true})

	for _, row := range a.Rows(`SELECT l.id::TEXT, l.status, EXISTS (
			SELECT FROM permissions_for(l.uses[1], l.source_id, NULL, NULL, catalog_today(), TRUE) p WHERE p.id = l.id)::TEXT
		FROM permission_record_list l`) {
		status := want[uuid.MustParse(row[0])]
		if row[1] != status || row[2] != fmt.Sprint(status == "in_force") {
			t.Errorf("the list says %s, the rule %s, want %s", row[1], row[2], status)
		}
		delete(want, uuid.MustParse(row[0]))
	}
	if len(want) != 0 {
		t.Errorf("not in the list: %v", want)
	}
}

// What nobody sees is no reason and no name. PostgreSQL has a list of its own, and here it is
// compared with what Unicode says about each character.
func TestWhatNobodySees(t *testing.T) {
	a := apptest.Start(t)
	shapeless := map[rune]bool{0x034F: true, 0x115F: true, 0x1160: true, 0x17B4: true, 0x17B5: true, 0x2800: true, 0x3164: true, 0xFFA0: true}
	texts, want := []string{}, []bool{}
	for r := rune(1); r <= unicode.MaxRune; r++ {
		switch {
		case unicode.In(r, unicode.Variation_Selector), shapeless[r]:
			want = append(want, false)
		case unicode.In(r, unicode.Prepended_Concatenation_Mark): // these are called formats, and are seen
			want = append(want, true)
		case unicode.In(r, unicode.Cc, unicode.Cf, unicode.Z):
			want = append(want, false)
		case unicode.In(r, unicode.L, unicode.N, unicode.P, unicode.S):
			want = append(want, true)
		default: // marks, private use, and what is nothing yet
			continue
		}
		texts = append(texts, string(r))
	}
	rows, err := a.Pool.Query(t.Context(), `SELECT is_visible(c) FROM unnest($1::TEXT[]) WITH ORDINALITY u (c, n) ORDER BY n`, texts)
	if err != nil {
		t.Fatal(err)
	}
	got, err := pgx.CollectRows(rows, pgx.RowTo[bool])
	if err != nil {
		t.Fatal(err)
	}
	for i := range got {
		if got[i] != want[i] {
			t.Errorf("U+%04X: visible %v, want %v", []rune(texts[i])[0], got[i], want[i])
		}
	}
	if len(got) != len(texts) || len(got) < 100_000 {
		t.Errorf("%d of %d characters", len(got), len(texts))
	}
}
