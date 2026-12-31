//go:build integration

package app_test

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync/atomic"
	"testing"

	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts/textstest"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

func surahsOf(b *apptest.Browser, id string) []fields {
	return listOf(b, "/v1/admin/text-versions/"+id+"/surahs")
}

// S81: no program sees that a line was lost and the others moved up. A person does, who
// compares each Surah with the publisher's own page.
func TestAPersonComparesEachSurah(t *testing.T) {
	a, b, _, e := withEdition(t)
	rows := textstest.Whole(1)
	textstest.Set(rows, 2, 100, func(r *textstest.Ayah) { r.Text = strings.Repeat("Lomi dera safu nite kola. ", 40) })
	textstest.Set(rows, 112, 3, func(r *textstest.Ayah) { r.Text = strings.Repeat("Lomi dera safu nite kola. ", 40) })
	drafted := func(b *apptest.Browser, edition string, file []byte) string { // the two long ones are asked about each time
		t.Helper()
		id := imported(b, edition, file)
		waitFor(b, id, "checking")
		for _, f := range findings(b, id, "") {
			answer(b, 200, f, fields{"answer": "accept"})
		}
		change(b, 200, id, "complete", nil)
		waitFor(b, id, "draft")
		return id
	}
	id := drafted(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", rows))
	if v := text(b, id); v["surahs_to_compare"] != 114.0 {
		t.Errorf("%v", v["surahs_to_compare"])
	}

	list := surahsOf(b, id)
	if len(list) != 114 {
		t.Fatalf("%d Surahs", len(list))
	}
	drawn := 0
	for i, s := range list {
		n := int(s["ayah_count"].(float64))
		var ayahs []int
		for _, a := range s["compare"].([]any) {
			ayahs = append(ayahs, int(a.(float64)))
		}
		want := min(n, 2+(n+49)/50)
		if s["surah"] != float64(i+1) || s["verdict"] != nil || s["segment_count"] != s["ayah_count"] || s["letters"].(float64) < 1 || s["expected_letters"].(float64) < 1 ||
			len(ayahs) != want || ayahs[0] != 1 || ayahs[len(ayahs)-1] != n || !slices.IsSorted(ayahs) || len(slices.Compact(slices.Clone(ayahs))) != want {
			t.Errorf("Surah %d: %v", i+1, s)
		}
		drawn += len(ayahs)
	}
	if got := fmt.Sprint(list[1]["odd_ayahs"], list[1]["stands_out"], list[111]["stands_out"], list[111]["odd_ayahs"], list[1]["compare"].([]any)[7:]); got != "[100] false true [3] [286]" {
		t.Errorf("what stands out: %s", got)
	}

	// Publishing refuses without all of them, and so does the database.
	missing := func() {
		t.Helper()
		if p := change(b, 422, id, "publish", nil); !slices.Equal(problems(p), []string{"text.comparison"}) {
			t.Errorf("%v", p)
		}
		if _, err := a.Pool.Exec(t.Context(), `UPDATE text_versions SET state = 'published' WHERE id = $1`, id); err == nil || !strings.Contains(err.Error(), "compared") {
			t.Errorf("the database: %v", err)
		}
	}
	missing()
	at := "/v1/admin/text-versions/" + id + "/surahs/"
	b.Refused(422, "validation_failed", "POST", at+"1/comparison", fields{"verdict": "same", "compared_with": "\u200B"})
	b.Refused(422, "validation_failed", "POST", at+"1/comparison", fields{"verdict": "perhaps", "compared_with": "p"})
	b.Refused(422, "validation_failed", "POST", at+"115/comparison", fields{"verdict": "same", "compared_with": "p"})
	for n := range 113 {
		compare(b, 200, id, n+1, "same")
	}
	missing()
	if v := compare(b, 200, id, 114, "same"); v["surahs_to_compare"] != 0.0 || v["state"] != "draft" {
		t.Errorf("%v", v)
	}
	if s := surahsOf(b, id)[113]; s["verdict"] != "same" || s["compared_with"] != "The printed book, 2nd edition." || s["compared_by_name"] == nil || s["compared_at"] == nil || s["same_as"] != nil {
		t.Errorf("%v", s)
	}
	change(b, 200, id, "publish", nil)
	compare(b, 409, id, 1, "same") // it is public: whoever sees a fault withdraws it

	// In a newer version only the Surahs are asked whose words changed. A blank is no word.
	textstest.Set(rows, 3, 5, func(r *textstest.Ayah) { r.Text += " Kemi." })
	textstest.Set(rows, 4, 5, func(r *textstest.Ayah) { r.Text += " " })
	newer := drafted(b, e, textstest.CSV("invented", "1.0.1", "2026-02-10", rows))
	open := func(id string) (surahs []float64) {
		for _, s := range surahsOf(b, id) {
			if s["verdict"] == nil {
				surahs = append(surahs, s["surah"].(float64))
			} else if s["same_as"] == nil || s["compared_by_name"] == nil {
				t.Errorf("who compared it, and where: %v", s)
			}
		}
		return surahs
	}
	if got := open(newer); !slices.Equal(got, []float64{3}) {
		t.Errorf("open: %v", got)
	}

	// "Not the same" ends the version, and what was compared before it still counts.
	if v := compare(b, 200, newer, 3, "not_same"); v["state"] != "refused" || !strings.Contains(v["reason"].(string), "Surah 3") || v["decided_by_name"] == nil {
		t.Errorf("%v", v)
	}
	change(b, 409, newer, "publish", nil)
	textstest.Set(rows, 5, 5, func(r *textstest.Ayah) { r.Text += " Kemi." })
	third := drafted(b, e, textstest.CSV("invented", "1.0.2", "2026-03-10", rows))
	if got := open(third); !slices.Equal(got, []float64{3, 5}) {
		t.Errorf("open: %v", got)
	}
	compare(b, 200, third, 3, "same")
	compare(b, 200, third, 5, "same")
	if n := a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'text_version.compare_surah' AND changes ? 'verdict' AND changes ? 'ayahs' AND NOT changes::TEXT LIKE '%printed book%'`); n != 114+3 {
		t.Errorf("%d comparisons stand in the audit log", n)
	}
	// A version that somebody refused for another reason vouches for nothing.
	change(b, 200, third, "refuse", fields{"reason": "The wrong file."})
	fourth := drafted(b, e, textstest.CSV("invented", "1.0.3", "2026-04-10", rows))
	if got := open(fourth); !slices.Equal(got, []float64{3, 5}) {
		t.Errorf("open: %v", got)
	}
	// Nor does another Edition, whatever words it has.
	other := drafted(b, newEdition(b, approvedSource(b, "other-press"), "of-another"), textstest.CSV("invented", "1.0.3", "2026-04-10", rows))
	if got := open(other); len(got) != 114 {
		t.Errorf("open: %d", len(got))
	}
	// Whatever was drawn once is not drawn everywhere.
	again := 0
	for i, s := range surahsOf(b, other) {
		if fmt.Sprint(s["compare"]) == fmt.Sprint(list[i]["compare"]) {
			again++
		}
	}
	if again > 60 || drawn < 114*3 {
		t.Errorf("%d Surahs have the same Ayahs again, of %d", again, drawn)
	}
}

// panics once, as a mistake in the program would.
type panics struct{ now *atomic.Bool }

func (p panics) Check(context.Context, db.Tx) error {
	if p.now.Swap(false) {
		panic("a mistake")
	}
	return nil
}

// Staff see why nothing comes, whatever the reason is.
func TestAnImportThatCannotFinish(t *testing.T) {
	var now atomic.Bool
	a, b, _, e := withEdition(t, fx.Decorate(func() catalog.Withdrawals { return panics{&now} }))
	for name, prepare := range map[string]func(id string){
		"the file is not to be read": func(id string) {
			withoutTriggers(t, a, `UPDATE text_versions SET file_key = 'texts/gone' WHERE id = $1`, id)
		},
		"the program has a mistake": func(string) { now.Store(true) },
	} {
		a.StopWorker()
		id := imported(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", textstest.Whole(1)))
		if n := a.Count(`SELECT max_attempts FROM river_job WHERE kind = 'text_import' AND args ->> 'text_version_id' = $1`, id); n != 8 {
			t.Errorf("%d attempts", n)
		}
		a.Exec(`UPDATE river_job SET max_attempts = 1 WHERE args ->> 'text_version_id' = $1`, id)
		prepare(id)
		a.StartWorker()
		eventually(t, name, func() bool { return text(b, id)["state"] != "importing" })
		if v := text(b, id); v["state"] != "refused" || v["problems"].([]any)[0].(fields)["code"] != "import_failed" || !strings.Contains(v["reason"].(string), "failed 1 times") {
			t.Errorf("%s: %v", name, v)
		}
	}
	// Answers of which no text can be made, however they came there: that is a reason too.
	rows := textstest.Whole(1)
	textstest.Set(rows, 2, 5, func(r *textstest.Ayah) { r.Text, r.Notes = "Balo zumi* fe tar konari gosume.", "" })
	id := imported(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", rows))
	waitFor(b, id, "checking")
	answer(b, 200, findings(b, id, "&kind=identity")[0], fields{"answer": "accept"})
	answer(b, 200, findings(b, id, "&kind=reading")[0], fields{"answer": "read", "choices": []string{"text"}})
	withoutTriggers(t, a, `UPDATE import_checks SET answer = '{"answer": "read", "choices": ["label"]}' WHERE text_version_id = $1 AND kind = 'reading'`, id)
	change(b, 200, id, "complete", nil)
	eventually(t, "it ends", func() bool { return text(b, id)["state"] != "building" })
	if v := text(b, id); v["state"] != "refused" || v["problems"].([]any)[0].(fields)["code"] != "cannot_be_made" {
		t.Errorf("%v", v)
	}
}

// A printed number that is not that of its Ayah is asked for each Ayah, also when there are many.
func TestAWrongNumberIsAnsweredByItself(t *testing.T) {
	_, b, _, e := withEdition(t)
	rows := textstest.Whole(1)
	for i := range rows {
		if rows[i].Surah == 36 && rows[i].Number > 1 { // each stands one line too low
			rows[i].Text = fmt.Sprintf("%d. %s", rows[i].Number-1, rows[i].Text)
		}
	}
	id := imported(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", rows))
	waitFor(b, id, "checking")
	open := findings(b, id, "&kind=reading")
	if len(open) != 82 || open[0]["details"].(fields)["alone"] != true {
		t.Fatalf("%d, %v", len(open), open[0])
	}
	b.Refused(409, "answer_alone", "POST", "/v1/admin/text-versions/"+id+"/answers", fields{"kind": "reading", "pattern": open[0]["pattern"], "choice": "label", "count": 82, "reason": "r"})
	if v := text(b, id); v["open_findings"] != 83.0 {
		t.Errorf("%v are open", v["open_findings"])
	}
	answer(b, 200, open[0], fields{"answer": "read", "choices": []string{"label"}})
}

// What the program does not know says nothing about a text: nobody is robbed of it, and the
// night goes on with the others.
func TestTextsOfOtherRules(t *testing.T) {
	a, b, _, e := withEdition(t)
	newer := drafted(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", textstest.Whole(1)))
	published(a, b, newer)
	broken := drafted(b, e, textstest.CSV("invented", "1.0.1", "2026-02-10", textstest.Whole(2)))
	if n := a.Count(`SELECT COUNT(*) FROM text_versions WHERE rules = 1`); n != 2 {
		t.Errorf("%d of 2 know their rules", n)
	}
	withoutTriggers(t, a, `UPDATE text_versions SET rules = 99, checked_at = '2026-01-01' WHERE id = $1`, newer) // looked at first
	withoutTriggers(t, a, `UPDATE segments SET notes = '[]', spoken_without_added_sha256 = repeat('0', 64) WHERE text_version_id = $1 AND surah_id = 114`, broken)
	var svc *catalog.Service
	a.Process(fx.Populate(&svc))
	if err := svc.CheckTexts(t.Context()); err == nil {
		t.Error("nobody is told")
	}
	if text(b, newer)["state"] != "published" || text(b, broken)["state"] != "withdrawn" {
		t.Errorf("%v, %v", text(b, newer)["state"], text(b, broken)["state"])
	}
	change(b, 200, newer, "withdraw", fields{"reason": "r"})
	b.Refused(409, "unknown_rules", "POST", "/v1/admin/text-versions/"+newer+"/publish", nil)
}
