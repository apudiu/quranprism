//go:build integration

package app_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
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
