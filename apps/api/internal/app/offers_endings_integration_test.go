//go:build integration

package app_test

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"reflect"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/recitation"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// A worker that is killed while it looks leaves its job as running for ten minutes. The next
// look does not wait for that.
func TestALookGoesOnAfterAKilledWorker(t *testing.T) {
	a := apptest.Start(t)
	done := func() int {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'offers_look' AND state = 'completed'`)
	}
	stop := a.Process(queue.Worker)
	eventually(t, "the first look", func() bool { return done() == 1 })
	stop()
	a.Exec(`UPDATE river_job SET state = 'running', finalized_at = NULL, attempted_at = NOW(), attempted_by = '{gone}' WHERE kind = 'offers_look'`)
	time.Sleep(time.Until(time.Now().Truncate(time.Minute).Add(time.Minute + time.Second)))
	a.Process(queue.Worker)
	eventually(t, "the next look", func() bool { return done() == 1 })
}

// hearer writes down what it is told, in its transaction and in memory.
type hearer struct {
	name  string
	mu    sync.Mutex
	fails bool
	takes time.Duration
	heard []recitation.OfferEnding
}

func (h *hearer) OfferListener() string { return h.name }

func (h *hearer) OffersEnded(ctx context.Context, tx db.Tx, ended []recitation.OfferEnding) error {
	time.Sleep(h.takes)
	h.mu.Lock()
	defer h.mu.Unlock()
	for range ended {
		if _, err := tx.Pgx.Exec(ctx, `INSERT INTO login_attempts (email, succeeded) VALUES ('heard@b.test', TRUE)`); err != nil {
			return err
		}
	}
	if h.fails {
		return errors.New("not now")
	}
	h.heard = append(h.heard, ended...)
	return nil
}

// told is what it heard since it was asked last.
func (h *hearer) told() []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []string{}
	for _, e := range h.heard {
		surah := "all"
		if e.Surah != nil {
			surah = fmt.Sprint(*e.Surah)
		}
		where := fmt.Sprint(e.Countries)
		if len(e.Countries) > 5 {
			where = fmt.Sprint(len(e.Countries), " countries")
		}
		out = append(out, fmt.Sprint(e.ReciterID, " ", surah, " ", where, " ", e.Reasons))
	}
	h.heard = nil
	slices.Sort(out)
	return out
}

// What ends is told once, whoever or whatever ended it, and nothing is lost on the way.
func TestWhatStopsBeingOfferedIsToldOnce(t *testing.T) {
	a := apptest.Start(t)
	ingested(t, a)
	var svc *recitation.Service
	a.Process(fx.Populate(&svc))
	w, voices := kinds(false)
	w.put(t, a)
	defer w.emptied(t, a)
	h := &hearer{name: "test"}
	look := func(want ...string) {
		t.Helper()
		if err := svc.LookAtOffers(t.Context(), h); (err != nil) != h.fails {
			t.Fatal(err)
		}
		if got := h.told(); !slices.Equal(got, want) {
			t.Errorf("told  %v\nwant  %v", got, want)
		}
	}
	line := func(voice, surah, where string, reasons ...string) string {
		return fmt.Sprint(voices[voice].id, " ", surah, " ", where, " ", reasons)
	}
	uses := func(voice, use, change string) {
		t.Helper()
		withoutTriggers(t, a, `UPDATE permission_records p SET `+change+` FROM reciters r LEFT JOIN editions e ON e.id = r.edition_id WHERE '`+use+`' = ANY (p.uses) AND p.source_id IN (r.source_id, e.source_id) AND r.id = $1`, voices[voice].id)
	}
	look() // what is there when it begins is no news
	if n := a.Count(`SELECT COUNT(*) FROM offers_seen`); n != 4 {
		t.Fatalf("%d were seen", n)
	}

	// Nobody did anything: the last day of a permission has passed.
	uses("arabic", "audio_hosting", `valid_from = catalog_today() - 9, valid_until = catalog_today() - 1`)
	look(line("arabic", "112", "[]", "permission.audio_hosting"))
	look()
	uses("arabic", "audio_hosting", `valid_until = NULL`)
	look()
	withoutTriggers(t, a, `UPDATE reciter_surahs SET state = 'withdrawn', reason = 'r' WHERE reciter_id = $1`, voices["arabic"].id)
	withoutTriggers(t, a, `UPDATE sources SET state = 'withdrawn' WHERE id = $1`, voices["arabic"].source)
	look(line("arabic", "112", "[]", "source.approval", "surah.published"))

	// In some countries, by a block and by a permission that reaches less far.
	a.Exec(`INSERT INTO country_blocks (edition_id, country, reason) VALUES ($1, 'FR', 'r')`, voices["translation"].edition)
	uses("streamed", "text_display", `worldwide = FALSE, countries = '{DE, GB}'`)
	countries := a.Count(`SELECT cardinality(country_codes())`) - 2
	all := []string{line("translation", "all", "[FR]", "country.blocked"), line("streamed", "all", fmt.Sprint(countries, " countries"), "country.permission")}
	slices.Sort(all)
	look(all...)
	look()
	a.Exec(`DELETE FROM country_blocks`)
	look()
	a.Exec(`INSERT INTO country_blocks (source_id, country, reason) VALUES ($1, 'FR', 'r')`, voices["translation"].source)
	look(line("translation", "all", "[FR]", "country.blocked"))

	// Somebody who cannot write it down hears it again, and holds up nobody else.
	h.fails = true
	withoutTriggers(t, a, `UPDATE translators SET is_disabled = TRUE WHERE id = $1`, voices["commissioned"].edition)
	other := &hearer{name: "other"}
	if err := svc.LookAtOffers(t.Context(), h, other); err == nil || len(other.told()) != 1 {
		t.Errorf("%v", err)
	}
	withoutTriggers(t, a, `UPDATE translators SET is_disabled = FALSE`)
	look() // offered again meanwhile
	h.fails = false
	before := a.Count(`SELECT COUNT(*) FROM login_attempts`)
	look(line("commissioned", "112", "[]", "translator.enabled"))
	if n := a.Count(`SELECT COUNT(*) FROM login_attempts`) - before; n != 1 {
		t.Errorf("%d rows were written with it", n)
	}
	// Whoever is new hears only of what ends from now on, and many who look at once tell it once.
	late := &hearer{name: "late"}
	if err := svc.LookAtOffers(t.Context(), late); err != nil || len(late.told()) != 0 {
		t.Errorf("%v", err)
	}
	withoutTriggers(t, a, `UPDATE reciters SET state = 'disabled' WHERE id = ANY ($1)`, []uuid.UUID{voices["commissioned"].id, voices["streamed"].id, voices["translation"].id})
	late.takes = time.Second // the others come while it still writes
	var group sync.WaitGroup
	for range 6 {
		group.Go(func() {
			if err := svc.LookAtOffers(t.Context(), late, h); err != nil {
				t.Error(err)
			}
		})
	}
	group.Wait()
	if one, two := late.told(), h.told(); len(one) != 3 || !slices.Equal(one, two) {
		t.Errorf("%v\n%v", one, two)
	}
}

// A change by staff is noticed at once, by the job that it puts into the queue.
func TestAChangeByStaffIsNoticedAtOnce(t *testing.T) {
	h := &hearer{name: "at-once"}
	s := atStudio(t, recitation.ListensToOffers(func() *hearer { return h }))
	ar := s.arabic("a-reciter", nil)
	permit(s.Browser, s.source, fields{"uses": []string{"audio_hosting", "storage"}})
	s.confirms(ar)
	s.hears(ar, "", 112, tone(t, 1), tone(t, 2), tone(t, 3), tone(t, 4))
	s.checked(ar, "", 112)
	s.publishes(ar, "", 112)
	s.Send(200, "POST", "/v1/admin/reciters/"+ar+"/publish", nil)
	eventually(t, "it is seen", func() bool { return s.a.Count(`SELECT COUNT(*) FROM offers_seen WHERE reciter_id = $1`, ar) == 1 })
	s.Send(200, "POST", "/v1/admin/sources/"+s.source+"/withdraw", fields{"reason": "They declined."})
	eventually(t, "it is told", func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.heard) == 1 && slices.Equal(h.heard[0].Reasons, []string{"source.approval"})
	})
	// Its purge takes the row, and the end of it was told already.
	s.Send(200, "POST", "/v1/admin/sources/"+s.source+"/purge", fields{"slug": "example-press"})
	if n := s.a.Count(`SELECT COUNT(*) FROM reciter_surahs`); n != 0 {
		t.Errorf("%d are left", n)
	}
}

// The check of the night takes away one Reciter after the other, while the job looks and a
// permission ends: each Surah is told once, whichever comes first and in whichever look.
func TestTheCheckOfTheNightTellsNothingTwice(t *testing.T) {
	a := apptest.Start(t)
	ingested(t, a)
	var svc *recitation.Service
	a.Process(fx.Populate(&svc))
	for range 5 {
		w, voices := kinds(false) // four voices with one Surah each, of which no file is there
		w.put(t, a)
		h := &hearer{name: "test"}
		if err := svc.LookAtOffers(t.Context(), h); err != nil {
			t.Fatal(err)
		}
		withoutTriggers(t, a, `UPDATE permission_records SET valid_from = catalog_today() - 9, valid_until = catalog_today() - 1 WHERE source_id = $1`, voices["arabic"].source)
		var group sync.WaitGroup
		for range 4 {
			group.Go(func() {
				for range 5 {
					if err := svc.LookAtOffers(t.Context(), h); err != nil {
						t.Error(err)
					}
				}
			})
		}
		group.Go(func() {
			if fallen, err := svc.CheckOffers(t.Context()); err != nil || fallen < 4 { // a fifth is published and not offered
				t.Errorf("%d have fallen, %v", fallen, err)
			}
		})
		group.Wait()
		if err := svc.LookAtOffers(t.Context(), h); err != nil {
			t.Fatal(err)
		}
		told := map[uuid.UUID]int{}
		for _, e := range h.heard {
			if told[e.ReciterID]++; e.Surah == nil || *e.Surah != 112 {
				t.Errorf("%v", e)
			}
		}
		if len(told) != 4 || len(h.heard) != 4 {
			t.Errorf("four Surahs ended, and was told %v", h.told())
		}
		w.emptied(t, a)
	}
}

// ADM-16: staff hear 60 days before what will stop being offered, and why.
func TestWhatWillStopBeingOffered(t *testing.T) {
	a, b := staff(t)
	a.Grant(admin, "Recitation", recitationPermissions...)
	w, voices := kinds(false)
	for i := range w.records {
		w.records[i].until = ""
	}
	of := func(voice, use string) *record {
		return &w.records[slices.IndexFunc(w.records, func(r record) bool {
			v := voices[voice]
			return r.uses[0] == use && (r.source == v.source || v.edition != uuid.Nil && r.source == w.editions[v.edition].source)
		})]
	}
	of("arabic", "audio_hosting").until, of("arabic", "storage").until = inDays(10), inDays(20)
	of("commissioned", "recording").until = inDays(61)
	of("commissioned", "storage").until = inDays(60)
	more := *of("translation", "storage") // goes on, but only there
	of("translation", "storage").until = inDays(0)
	more.id, more.countries = uuid.New(), []string{"DE"}
	next := *of("streamed", "audio_streaming") // followed by one that allows the same
	next.id, next.follows, next.from = uuid.New(), next.id, inDays(5)
	w.records = append(w.records, more, next)
	w.put(t, a)
	defer w.emptied(t, a)
	var got []string
	for _, e := range listOf(b, "/v1/admin/ending-offers") {
		got = append(got, fmt.Sprint(e["reciter_id"], " ", e["last_day"], " ", e["days_left"], " ", e["surahs"], " ", len(e["countries"].([]any)), " ", missing(e["missing"])))
	}
	want := []string{
		fmt.Sprint(voices["translation"].id, " ", inDays(0), " 0 [] ", a.Count(`SELECT cardinality(country_codes())`)-1, " []"),
		fmt.Sprint(voices["arabic"].id, " ", inDays(10), " 10 [112] 0 [permission.audio_hosting]"),
		fmt.Sprint(voices["commissioned"].id, " ", inDays(60), " 60 [112] 0 [permission.storage]"),
	}
	if !slices.Equal(got, want) {
		t.Errorf("got  %v\nwant %v", got, want)
	}
}

// endingByAskingEachDay is ListOffersEndingSoon without anything that spares time: it asks the
// whole rule, for each Reciter on each day on which any permission ends.
const endingByAskingEachDay = `WITH days AS MATERIALIZED (
    SELECT DISTINCT e.last_day FROM permission_ending e WHERE e.last_day <= catalog_today() + 60
), today AS MATERIALIZED (
    SELECT o.reciter_id, array_agg(o.surah_id) AS surahs, blocked_countries(o.reciter_id, catalog_today()) AS blocked FROM offered_recitation o GROUP BY o.reciter_id
), later AS (
    SELECT t.reciter_id, d.last_day, a.missing, t.blocked,
        CASE WHEN a.missing <> '{}' THEN t.surahs ELSE ARRAY (SELECT rs.surah_id FROM reciter_surahs rs
            CROSS JOIN LATERAL offer_of_surah(rs.reciter_id, rs.surah_id, rs.text_version_id, rs.files_sha256, a.only_latest) b (missing)
            WHERE rs.reciter_id = t.reciter_id AND rs.surah_id = ANY (t.surahs) AND b.missing <> '{}') END AS ending
    FROM today t CROSS JOIN days d JOIN reciters r ON r.id = t.reciter_id
    CROSS JOIN LATERAL offer_of_reciter(r.id, r.state, d.last_day + 1) a (missing, only_latest, selectable, is_demo)
), found AS (
    SELECT l.reciter_id, l.last_day, l.ending, CASE WHEN l.missing <> '{}' THEN l.missing WHEN l.ending <> '{}' THEN ARRAY ['text.latest'] ELSE '{}' END AS missing,
        CASE WHEN l.missing <> '{}' THEN '{}' ELSE ARRAY (SELECT unnest(blocked_countries(l.reciter_id, l.last_day + 1)) EXCEPT SELECT unnest(l.blocked) ORDER BY 1) END AS countries
    FROM later l
)
SELECT DISTINCT ON (f.last_day, r.name, r.slug) r.id AS reciter_id, r.slug, r.name, f.last_day::DATE AS last_day, (f.last_day - catalog_today())::INTEGER AS days_left,
    ARRAY (SELECT unnest(f.ending) ORDER BY 1)::SMALLINT[] AS surahs, f.missing::TEXT[] AS missing, f.countries::TEXT[] AS countries
FROM found f JOIN reciters r ON r.id = f.reciter_id
WHERE (f.ending <> '{}' OR f.countries <> '{}')
  AND NOT EXISTS (SELECT FROM found g WHERE g.reciter_id = f.reciter_id AND g.last_day < f.last_day AND g.ending @> f.ending AND g.countries @> f.countries)
ORDER BY f.last_day, r.name NULLS LAST, r.slug`

// What is spared may change nothing. Random catalogs with ends, beginnings and followers on
// many days, in both modes.
func TestWhatWillStopIsTheSameAsAskingEachDay(t *testing.T) {
	a := apptest.Start(t)
	ingested(t, a)
	seed := rand.Uint64()
	r := rand.New(rand.NewPCG(seed, 7))
	t.Logf("seed %d", seed)
	ends, later := 0, 0
	for n := range 12 {
		w := aWorld(r, n%3 == 0, 60)
		for i := range w.records {
			p := &w.records[i]
			switch r.IntN(6) {
			case 0, 1:
				p.from, p.until = inDays(-9), inDays(r.IntN(66))
			case 2:
				p.from, p.until = inDays(r.IntN(40)), ""
			case 3:
				begins := r.IntN(30)
				p.from, p.until = inDays(begins), inDays(begins+r.IntN(40))
			}
			if r.IntN(5) == 0 { // another one goes on from there, for as much or for less
				next := *p
				next.id, next.follows, next.from, next.until = uuid.New(), p.id, inDays(r.IntN(50)), ""
				switch r.IntN(4) { // the one before ends also with one that is withdrawn, or for somebody else
				case 0:
					next.countries = []string{"DE", "FR"}
				case 1:
					next.isWithdrawn = true
				case 2:
					next.named, next.editions, next.reciters = true, nil, []uuid.UUID{uuid.New()}
				}
				if !slices.ContainsFunc(w.records, func(o record) bool { return o.follows == p.id }) {
					w.records = append(w.records, next)
				}
			}
		}
		w.put(t, a)
		got, err := sqlcdb.New(a.Pool).ListOffersEndingSoon(t.Context(), 60)
		if err != nil {
			t.Fatal(err)
		}
		rows, err := a.Pool.Query(t.Context(), endingByAskingEachDay)
		if err != nil {
			t.Fatal(err)
		}
		want, err := pgx.CollectRows(rows, pgx.RowToStructByPos[sqlcdb.ListOffersEndingSoonRow])
		if err != nil {
			t.Fatal(err)
		}
		if !slices.EqualFunc(got, want, func(x, y sqlcdb.ListOffersEndingSoonRow) bool { return reflect.DeepEqual(x, y) }) {
			t.Fatalf("seed %d, catalog %d: %d rows, and by asking each day %d\n%v\n\n%v", seed, n, len(got), len(want), got, want)
		}
		for _, e := range got {
			if e.DaysLeft > 2 {
				later++
			}
		}
		ends += len(got)
		w.emptied(t, a)
	}
	t.Logf("%d ends, %d of them later than in two days", ends, later)
	if later < 100 {
		t.Errorf("only %d ends in days to come: this proves little", later)
	}
}
