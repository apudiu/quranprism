//go:build integration

package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts/textstest"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// decisionsAboutTexts are the operations that change a text version, and what each one logs.
var decisionsAboutTexts = map[string]string{
	"answer-text-finding": "text_finding.answer", "answer-alike-text-findings": "text_version.answer", "complete-text-check": "text_version.complete",
	"compare-surah-of-text": "text_version.compare_surah",
	"refuse-text-version":   "text_version.refuse", "publish-text-version": "text_version.publish", "withdraw-text-version": "text_version.withdraw",
}

// ingested puts the Arabic text there, which every segment refers to.
func ingested(t *testing.T, a *apptest.App) {
	t.Helper()
	if a.Count(`SELECT COUNT(*) FROM ayahs`) == 6236 {
		return
	}
	if _, err := textOf(a).Ingest(t.Context()); err != nil {
		t.Fatal(err)
	}
}

// withEdition is staff with an Edition whose texts may be published.
func withEdition(t *testing.T, options ...fx.Option) (a *apptest.App, b *apptest.Browser, source, edition string) {
	t.Helper()
	a, b = staff(t, options...)
	ingested(t, a)
	source = approvedSource(b, "example-press")
	edition = newEdition(b, source, "the-meanings")
	permit(b, source, nil)
	return a, b, source, edition
}

func importing(edition string) string {
	return "/v1/admin/editions/" + edition + "/text-versions?retrieved_on=2026-05-01"
}

func imported(b *apptest.Browser, edition string, file []byte) string {
	return b.Upload(200, importing(edition), file)["text_version"].(fields)["id"].(string)
}

func text(b *apptest.Browser, id string) fields {
	return b.Send(200, "GET", "/v1/admin/text-versions/"+id, nil)
}

func waitFor(b *apptest.Browser, id, state string) fields {
	var v fields
	for range 1500 {
		if v = text(b, id); v["state"] == state {
			return v
		}
		if v["state"] == "refused" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	b.Fatal("never", state, v)
	return nil
}

func findings(b *apptest.Browser, id, query string) []fields {
	return listOf(b, "/v1/admin/text-versions/"+id+"/findings?limit=100"+query)
}

func answer(b *apptest.Browser, want int, finding fields, body fields) fields {
	return b.Send(want, "POST", "/v1/admin/text-findings/"+finding["id"].(string)+"/answer", with(fields{"reason": "I have looked."}, body))
}

// drafted imports a file of which only the identity is in question, if anything is.
func drafted(b *apptest.Browser, edition string, file []byte) string {
	id := imported(b, edition, file)
	for range 1500 {
		switch v := text(b, id); v["state"] {
		case "checking":
			for _, f := range findings(b, id, "") {
				if f["kind"] != "identity" && f["kind"] != "version" {
					b.Fatal("a finding that was not expected:", f)
				}
				answer(b, 200, f, fields{"answer": "accept"})
			}
			b.Send(200, "POST", "/v1/admin/text-versions/"+id+"/complete", nil)
		case "draft":
			return id
		case "refused":
			b.Fatal(v)
		}
		time.Sleep(20 * time.Millisecond)
	}
	b.Fatal("never a draft")
	return ""
}

func change(b *apptest.Browser, want int, id, what string, body any) fields {
	return b.Send(want, "POST", "/v1/admin/text-versions/"+id+"/"+what, body)
}

// compared says of every Surah that nobody has compared yet that it is the same, in one step:
// one by one it takes seconds. TestAPersonComparesEachSurah does it as a person does.
func compared(a *apptest.App, id string) {
	a.Exec(`UPDATE surah_comparisons SET verdict = 'same', compared_with = 'The book.', compared_at = NOW() WHERE text_version_id = $1 AND verdict IS NULL`, id)
}

func compare(b *apptest.Browser, want int, id string, surah any, verdict string) fields {
	return b.Send(want, "POST", fmt.Sprintf("/v1/admin/text-versions/%s/surahs/%v/comparison", id, surah), fields{"verdict": verdict, "compared_with": "The printed book, 2nd edition."})
}

func published(a *apptest.App, b *apptest.Browser, id string) fields {
	compared(a, id)
	return change(b, 200, id, "publish", nil)
}

// withoutTriggers does what only somebody with the whole database in their hands can do.
func withoutTriggers(t *testing.T, a *apptest.App, sql string, args ...any) {
	t.Helper()
	tx, err := a.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(t.Context())) }()
	if _, err := tx.Exec(t.Context(), `SET LOCAL session_replication_role = replica`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(t.Context(), sql, args...); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	if err := tx.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
}

// hasText gives an Edition a published text of which nothing is there but the row.
func hasText(t *testing.T, a *apptest.App, edition string) {
	t.Helper()
	withoutTriggers(t, a, `INSERT INTO text_versions (edition_id, state, file_key, file_bytes, file_sha256, retrieved_on, version, released_at, rules, passed_at, segment_count)
		VALUES ($1, 'published', 'none', 1, repeat('0', 64), CURRENT_DATE, '1', NOW(), 1, NOW(), 1)`, edition)
}

func bytesAt(t *testing.T, url any) []byte {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, url.(string), nil)
	if err != nil {
		t.Fatal(err)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

// From the file of a publisher to a published text, with something of each kind in it that a
// person has to answer.
func TestATextFromTheFileToItsPublishing(t *testing.T) {
	a, b, _, e := withEdition(t)
	rows := textstest.Whole(1)
	set := func(surah, number int16, text, notes string) {
		textstest.Set(rows, surah, number, func(r *textstest.Ayah) { r.Text, r.Notes = text, notes })
	}
	set(2, 10, "Balo kemi (doru vani) \u00A0 seta.  ", "")                       // round brackets, blanks that stay
	set(2, 11, "Balo kemi [1 doru vani tesi moka.", "[1] Nuro.")                 // a bracket that is open
	set(2, 12, "Balo <b>kemi</b> doru vani tesi moka.", "")                      // markup
	set(2, 13, "Balo <b>kemi</b> doru vani tesi noka.", "")                      // the same again
	set(2, 20, "Lomi dera safu nite kola beru mina tosa velu[1].", "[1] Dorra.") // joined, not to the last byte
	set(2, 21, "Lomi dera safu nite kola beru mina tosa velu[1]. ", "[1] Dorra.")
	file := textstest.CSV("invented", "1.0.0", "2026-01-10", rows)

	began := time.Now()
	first := b.Upload(200, importing(e), file)
	if first["already_there"] != false || first["text_version"].(fields)["state"] != "importing" {
		t.Fatalf("%v", first)
	}
	id := first["text_version"].(fields)["id"].(string)
	v := waitFor(b, id, "checking")
	t.Logf("received, read and checked after %s", time.Since(began))
	if v["version"] != "1.0.0" || v["format"] != "quranenc_csv" || !strings.HasPrefix(v["released_at"].(string), "2026-01-10") || v["retrieved_on"] != "2026-05-01" ||
		v["findings"] != v["open_findings"] || v["segment_count"] != 0.0 || v["passed_at"] != nil || v["about"].(fields)["id"] != "invented" {
		t.Errorf("%v", v)
	}
	kinds := map[string]int{}
	for _, c := range listOf(b, "/v1/admin/text-versions/"+id+"/finding-counts") {
		kinds[c["kind"].(string)] += int(c["count"].(float64))
	}
	if fmt.Sprint(kinds) != "map[identity:1 joined:1 markup:2 reading:1 round_brackets:1]" {
		t.Fatalf("found: %v", kinds)
	}

	// Whoever answers can read the whole text already, as it was received.
	read := b.Send(200, "GET", "/v1/admin/text-versions/"+id+"/segments?surah=2", nil)
	if list := read["items"].([]any); read["made"] != false || len(list) != 286 || list[9].(fields)["raw"] != rows[7+9].Text || list[10].(fields)["notes_raw"] != "[1] Nuro." || list[9].(fields)["spoken"] != "" {
		t.Errorf("before it is made: %v, %v", read["made"], len(list))
	}
	b.Refused(409, "wrong_state", "GET", "/v1/admin/text-versions/"+id+"/surahs", nil)

	// Nothing is answered beforehand, and nothing goes on before all is.
	if open := findings(b, id, "&open=true"); len(open) != 6 || len(findings(b, id, "&open=false")) != 0 {
		t.Errorf("%d are open", len(open))
	}
	b.Refused(409, "findings_open", "POST", "/v1/admin/text-versions/"+id+"/complete", nil)
	b.Refused(409, "wrong_state", "POST", "/v1/admin/text-versions/"+id+"/publish", nil)
	one := func(kind string) fields { return findings(b, id, "&kind="+kind)[0] }

	answer(b, 200, one("identity"), fields{"answer": "accept"})
	answer(b, 200, one("round_brackets"), fields{"answer": "added"})
	reading := one("reading")
	places := reading["details"].(fields)["places"].([]any)
	if at := places[0].(fields); at["sign"] != "[" || at["at"] != 10.0 {
		t.Errorf("where it is: %v", at)
	}
	b.Refused(422, "answer_does_not_fit", "POST", "/v1/admin/text-findings/"+reading["id"].(string)+"/answer", fields{"answer": "accept", "reason": "r"})
	b.Refused(422, "answer_does_not_fit", "POST", "/v1/admin/text-findings/"+reading["id"].(string)+"/answer", fields{
		"answer": "read", "reason": "r", "runs": []any{fields{"k": "text", "s": "Balo kemi doru vani tesi moka."}}}) // a letter is missing
	b.Refused(422, "validation_failed", "POST", "/v1/admin/text-findings/"+reading["id"].(string)+"/answer", fields{
		"answer": "read", "reason": "\u200B", "runs": []any{fields{"k": "text", "s": "Balo kemi [1 doru vani tesi moka."}}})
	inNotes := 0
	for _, p := range places {
		if p.(fields)["in"] == "notes" {
			inNotes++
		}
	}
	byHand := fields{"answer": "read", "runs": []any{
		fields{"k": "text", "s": "Balo kemi "}, fields{"k": "note", "s": "[1"}, fields{"k": "text", "s": " doru vani tesi moka."}}}
	if inNotes > 0 {
		t.Fatalf("places in the notes: %v", places)
	}
	answer(b, 200, reading, byHand)
	joined := one("joined")
	answer(b, 422, joined, fields{"answer": "joined", "passages": []any{fields{"ayah_from": 20, "ayah_to": 21}}}) // whose text?
	answer(b, 200, joined, fields{"answer": "separate"})
	got := answer(b, 200, joined, fields{"answer": "joined", "passages": []any{fields{"ayah_from": 20, "ayah_to": 21, "text_of": 21}}}) // a second thought
	if got["answered_by_name"] == nil || got["reason"] != "I have looked." || got["answer"].(fields)["answer"] != "joined" || got["answered_at"] == nil {
		t.Errorf("%v", got)
	}

	answer(b, 200, findings(b, id, "&kind=markup")[0], fields{"answer": "accept", "reason": "This one by itself."})
	alike := findings(b, id, "&kind=markup&open=true")[0]
	all := fields{"kind": "markup", "pattern": alike["pattern"], "count": 2, "reason": "They are printed like this."}
	b.Refused(409, "findings_changed", "POST", "/v1/admin/text-versions/"+id+"/answers", all)
	b.Refused(422, "validation_failed", "POST", "/v1/admin/text-versions/"+id+"/answers", with(all, fields{"kind": "joined"}))
	if text(b, id)["open_findings"] != 1.0 {
		t.Error("a wrong count answered something")
	}
	if v := change(b, 200, id, "answers", with(all, fields{"count": 1})); v["open_findings"] != 0.0 {
		t.Errorf("%v", v)
	}
	var reasons []string
	for _, f := range findings(b, id, "&kind=markup") {
		reasons = append(reasons, f["reason"].(string))
	}
	if !slices.Equal(reasons, []string{"This one by itself.", "They are printed like this."}) {
		t.Errorf("what was answered by itself: %q", reasons)
	}

	began = time.Now()
	change(b, 200, id, "complete", nil)
	v = waitFor(b, id, "draft")
	t.Logf("made after %s", time.Since(began))
	if v["segment_count"] != 6235.0 || v["passed_at"] == nil || v["checked_at"] == nil || len(v["sha256"].(string)) != 64 {
		t.Errorf("%v", v)
	}
	answer(b, 409, one("identity"), fields{"answer": "accept"}) // too late

	// Every text is in the database as it stands in the file, to the last byte.
	stored := map[string][2]string{}
	for _, r := range a.Rows(`SELECT surah_id || ':' || ayah_from, encode(convert_to(raw, 'UTF8'), 'hex'), encode(convert_to(notes_raw, 'UTF8'), 'hex') FROM segments`) {
		stored[r[0]] = [2]string{r[1], r[2]}
	}
	for _, r := range rows {
		if key := fmt.Sprintf("%d:%d", r.Surah, r.Number); key != "2:20" && key != "2:21" && stored[key] != [2]string{fmt.Sprintf("%x", r.Text), fmt.Sprintf("%x", r.Notes)} {
			t.Errorf("%s: %q is not %q", key, stored[key], r.Text)
		}
	}
	segments := map[float64]fields{}
	for _, s := range listOf(b, "/v1/admin/text-versions/"+id+"/segments?surah=2") {
		segments[s["ayah_from"].(float64)] = s
	}
	for ayah, want := range map[float64]string{
		10: "Balo kemi doru vani seta.", 11: "Balo kemi doru vani tesi moka.", 12: "Balo <b>kemi</b> doru vani tesi moka.",
		20: "Lomi dera safu nite kola beru mina tosa velu.",
	} {
		if s := segments[ayah]; s["spoken"] != want {
			t.Errorf("2:%v is read %q, want %q", ayah, s["spoken"], want)
		}
	}
	if s := segments[20]; s["ayah_to"] != 21.0 || s["raw"] != "Lomi dera safu nite kola beru mina tosa velu[1]. " || segments[21] != nil || len(s["notes"].([]any)) != 1 {
		t.Errorf("the joined passage: %v", s)
	}

	// The original is what was received.
	if raw := bytesAt(t, b.Send(200, "GET", "/v1/admin/text-versions/"+id+"/file", nil)["url"]); !bytes.Equal(raw, file) {
		t.Errorf("%d bytes, and %d were received", len(raw), len(file))
	}

	compare(b, 200, id, 1, "same")
	if v := published(a, b, id); v["state"] != "published" || v["decided_by_name"] == nil || v["decided_at"] == nil {
		t.Errorf("%v", v)
	}
	b.Refused(409, "wrong_state", "POST", "/v1/admin/text-versions/"+id+"/publish", nil)
	b.Refused(409, "wrong_state", "POST", "/v1/admin/text-versions/"+id+"/refuse", fields{"reason": "r"})
	b.Refused(422, "validation_failed", "POST", "/v1/admin/text-versions/"+id+"/withdraw", fields{"reason": "\u200B"})
	if v := change(b, 200, id, "withdraw", fields{"reason": "They found a mistake."}); v["state"] != "withdrawn" || v["reason"] != "They found a mistake." {
		t.Errorf("%v", v)
	}
	if v := change(b, 200, id, "publish", nil); v["state"] != "published" || v["reason"] != "" {
		t.Errorf("%v", v)
	}
	var log []string
	for _, r := range a.Rows(`SELECT action || ' ' || actor_kind FROM audit_log WHERE subject_id = '` + id + `' ORDER BY created_at, id`) {
		if r[0] != "text_version.compare_surah user" || !slices.Contains(log, r[0]) {
			log = append(log, r[0])
		}
	}
	if want := []string{"text_version.import user", "text_version.check system", "text_version.answer user", "text_version.complete user", "text_version.build system",
		"text_version.compare_surah user", "text_version.publish user", "text_version.withdraw user", "text_version.publish user"}; !slices.Equal(log, want) {
		t.Errorf("logged: %q", log)
	}
}

// ADM-5: the same again changes nothing and says so.
func TestTheSameTextAgain(t *testing.T) {
	a, b, _, e := withEdition(t)
	rows := textstest.Whole(1)
	file := textstest.CSV("invented", "1.0.0", "2026-01-10", rows)
	id := drafted(b, e, file)
	before := a.Rows(`SELECT md5(string_agg(x::TEXT, '')) FROM text_versions x`)[0][0]
	logged := a.Count(`SELECT COUNT(*) FROM audit_log`)
	again := b.Upload(200, importing(e), file)
	if again["already_there"] != true || again["text_version"].(fields)["id"] != id || again["text_version"].(fields)["state"] != "draft" {
		t.Errorf("%v", again)
	}
	if a.Rows(`SELECT md5(string_agg(x::TEXT, '')) FROM text_versions x`)[0][0] != before || a.Count(`SELECT COUNT(*) FROM audit_log`) != logged {
		t.Error("something changed")
	}

	refused := func(id, code string) {
		t.Helper()
		eventually(t, code, func() bool { return text(b, id)["state"] != "importing" })
		v := text(b, id)
		if list := v["problems"].([]any); v["state"] != "refused" || len(list) == 0 || list[0].(fields)["code"] != code {
			t.Errorf("%s: %v", code, v)
		}
	}
	// Another kind of file with the same words is no new text.
	refused(imported(b, e, textstest.XML("invented", "1.0.1", "2026-02-10", rows)), "same_text")
	// One letter more, and it is.
	textstest.Set(rows, 112, 1, func(r *textstest.Ayah) { r.Text += "a" })
	other := drafted(b, e, textstest.XML("invented", "1.0.1", "2026-02-10", rows))
	if len(findings(b, other, "")) != 0 {
		t.Error("the publisher and the Edition are known, and somebody is asked all the same")
	}
	// The number of a version that is there already is a question.
	textstest.Set(rows, 112, 1, func(r *textstest.Ayah) { r.Text += "b" })
	third := imported(b, e, textstest.CSV("invented", "1.0.1", "2026-03-10", rows))
	waitFor(b, third, "checking")
	if f := findings(b, third, ""); len(f) != 1 || f[0]["kind"] != "version" {
		t.Errorf("%v", f)
	}
	// Once refused, its file can come again.
	change(b, 200, third, "refuse", fields{"reason": "Not this one."})
	if v := b.Upload(200, importing(e), textstest.CSV("invented", "1.0.1", "2026-03-10", rows)); v["already_there"] != false {
		t.Errorf("%v", v)
	}
	// The text of one translator under the name of another.
	elsewhere := newEdition(b, approvedSource(b, "other-press"), "of-another")
	foreign := imported(b, elsewhere, file)
	waitFor(b, foreign, "checking")
	if f := findings(b, foreign, ""); len(f) != 1 || f[0]["kind"] != "identity" || fmt.Sprint(f[0]["details"].(fields)["others"]) != "[the-meanings]" ||
		len(f[0]["details"].(fields)["texts"].([]any)) < 5 {
		t.Errorf("%v", f)
	}
	// From now on it is a question in the first Edition too, though the publisher is known there.
	textstest.Set(rows, 112, 1, func(r *textstest.Ayah) { r.Text += "c" })
	fourth := imported(b, e, textstest.CSV("invented", "1.0.3", "2026-04-10", rows))
	waitFor(b, fourth, "checking")
	if f := findings(b, fourth, ""); len(f) != 1 || f[0]["kind"] != "identity" || fmt.Sprint(f[0]["details"].(fields)["others"]) != "[of-another]" {
		t.Errorf("%v", f)
	}
}

func TestFilesThatCannotBeUsed(t *testing.T) {
	a, b, s, e := withEdition(t)
	rows := textstest.Whole(1)
	good := textstest.CSV("invented", "1.0.0", "2026-01-10", rows)
	lost := slices.Clone(rows)
	lost = slices.Delete(lost, 499, 500)
	silent := slices.Clone(rows)
	textstest.Set(silent, 108, 2, func(r *textstest.Ayah) { r.Text, r.Notes = "[1]", "[1] Lomi." })
	plain := []byte("surah,ayah,text\n1,1,Balo\n")
	broken := bytes.Replace(good, []byte("Translation of"), []byte("Translation \xE9of"), 1)
	for name, c := range map[string]struct {
		file        []byte
		query, code string
	}{
		"an Ayah is missing":     {textstest.CSV("invented", "1.0.0", "2026-01-10", lost), "", "missing"},
		"nothing to read":        {textstest.CSV("invented", "1.0.0", "2026-01-10", silent), "", "nothing_to_read"},
		"megabytes for a number": {bytes.Replace(good, []byte("6236,114,6,"), []byte("6236,"+strings.Repeat("balo", 500_000)+",6,"), 1), "", "no_number"},
		"it is not UTF-8":        {broken, "", "not_utf8"},
		"it is something else":   {[]byte("<html><body>Not found</body></html>"), "", "unknown_format"},
		"no version anywhere":    {plain, "", ""},
		"another version":        {good, "&version=2.0", "other_version"},
		"another day":            {good, "&released_on=2025-01-10", "other_version"},
	} {
		id := b.Upload(200, importing(e)+c.query, c.file)["text_version"].(fields)["id"].(string)
		eventually(t, name, func() bool { return text(b, id)["state"] != "importing" })
		v := text(b, id)
		list := v["problems"].([]any)
		if v["state"] != "refused" || len(list) == 0 || c.code != "" && list[0].(fields)["code"] != c.code || v["reason"] == "" || v["problem_count"] == 0.0 {
			t.Errorf("%s: %v", name, v)
		}
	}
	if n := a.Count(`SELECT MAX(length(t)) FROM (SELECT x::TEXT AS t FROM text_versions x UNION ALL SELECT x::TEXT FROM audit_log x) y`); n > 5000 {
		t.Errorf("a row has %d characters", n)
	}
	if n := a.Count(`SELECT COUNT(*) FROM segments`) + a.Count(`SELECT COUNT(*) FROM import_checks`); n != 0 {
		t.Errorf("%d rows of files that cannot be used", n)
	}

	at := importing(e)
	refuse := func(status int, code, path string, file []byte) {
		t.Helper()
		if p := b.Upload(status, path, file); p["code"] != code {
			t.Errorf("%s: %v", code, p)
		}
	}
	there := a.Count(`SELECT COUNT(*) FROM text_versions`)
	refuse(422, "text_empty", at, nil)
	refuse(422, "validation_failed", "/v1/admin/editions/"+e+"/text-versions", good)
	refuse(422, "validation_failed", "/v1/admin/editions/"+e+"/text-versions?retrieved_on=2999-01-01", good)
	refuse(422, "validation_failed", at+"&released_on=2999-01-01", good)
	refuse(413, "text_too_large", at, bytes.Repeat([]byte("a"), texts.MaxFile+1))
	b.Send(200, "POST", "/v1/admin/sources/"+s+"/withdraw", fields{"reason": "They declined."})
	refuse(409, "wrong_state", at, good)
	if n := a.Count(`SELECT COUNT(*) FROM text_versions`); n != there {
		t.Errorf("%d versions of files that were not taken", n-there)
	}
}

// TRA-13: another way of counting the Ayahs needs a table, and nobody guesses one.
func TestAnotherWayOfCounting(t *testing.T) {
	a, b, s, _ := withEdition(t)
	tr := b.Send(201, "POST", "/v1/admin/translators", fields{"language_id": idOfLanguage(b, "fr"), "name": "Balo Kemi"})["id"]
	e := b.Send(201, "POST", "/v1/admin/editions", fields{"slug": "counted-otherwise", "translator_id": tr, "source_id": s, "title": "T", "numbering": "other"})["id"].(string)

	// Its Surah 1 has the first two Ayahs as one, and so all after it are one less.
	rows := textstest.Whole(1)
	var theirs []textstest.Ayah
	mapping := "surah,ayah,standard_surah,standard_from,standard_to\n"
	for _, r := range rows {
		if r.Surah != 1 {
			theirs = append(theirs, r)
			mapping += fmt.Sprintf("%d,%d,%d,%d,%d\n", r.Surah, r.Number, r.Surah, r.Number, r.Number)
			continue
		}
		if r.Number == 2 {
			continue
		}
		n := max(1, r.Number-1)
		to := r.Number
		if r.Number == 1 {
			to = 2
		}
		theirs = append(theirs, textstest.Ayah{Surah: 1, Number: n, Text: r.Text, Notes: r.Notes})
		mapping += fmt.Sprintf("1,%d,1,%d,%d\n", n, r.Number, to)
	}
	file := textstest.CSV("counted", "1.0.0", "2026-01-10", theirs)
	if p := b.Upload(422, importing(e), file); p["code"] != "mapping_missing" || !strings.Contains(fmt.Sprint(p), "6,236") {
		t.Errorf("%v", p)
	}
	at := "/v1/admin/editions/" + e + "/text-mappings"
	if p := b.Upload(422, at, []byte("surah,ayah\n1,1\n")); p["code"] != "mapping_unusable" || len(problems(p)) == 0 {
		t.Errorf("%v", p)
	}
	name := b.Upload(201, at, []byte(mapping))["mapping"].(string)
	for _, wrong := range []string{"mapping-" + strings.Repeat("0", 64) + ".csv", "../" + name, "x"} {
		if p := b.Upload(422, importing(e)+"&mapping="+url.QueryEscape(wrong), file); p["code"] != "mapping_missing" {
			t.Errorf("%s: %v", wrong, p)
		}
	}
	id := b.Upload(200, importing(e)+"&mapping="+name, file)["text_version"].(fields)["id"].(string)
	waitFor(b, id, "checking")
	for _, f := range findings(b, id, "") {
		answer(b, 200, f, fields{"answer": "accept"})
	}
	change(b, 200, id, "complete", nil)
	if v := waitFor(b, id, "draft"); v["segment_count"] != 6235.0 || v["has_mapping"] != true {
		t.Errorf("%v", v)
	}
	if got := a.Rows(`SELECT ayah_from || '-' || ayah_to || ' ' || raw FROM segments WHERE surah_id = 1 ORDER BY ayah_from LIMIT 2`); got[0][0] != "1-2 "+rows[0].Text || got[1][0] != "3-3 "+rows[2].Text {
		t.Errorf("%v", got)
	}
	// One that counts as we do needs none.
	standard := newEdition(b, s, "as-we-do")
	if p := b.Upload(422, importing(standard)+"&mapping="+name, file); p["code"] != "validation_failed" {
		t.Errorf("%v", p)
	}
}

// Whoever has the database in their hands, or a script with a mistake, changes no letter.
func TestNobodyChangesAText(t *testing.T) {
	a, b, _, e := withEdition(t)
	id := drafted(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", textstest.Whole(1)))
	published(a, b, id)
	rows := textstest.Whole(2)
	open := imported(b, e, textstest.CSV("another", "1.0.1", "2026-02-10", rows))
	waitFor(b, open, "checking")

	whole := `SELECT md5(string_agg(t, '')) FROM (SELECT x::TEXT AS t FROM text_versions x UNION ALL SELECT x::TEXT FROM import_checks x UNION ALL SELECT x::TEXT FROM surah_comparisons x UNION ALL SELECT x::TEXT FROM segments x ORDER BY 1) y`
	before := a.Rows(whole)[0][0]
	for _, sql := range []string{
		`UPDATE segments SET raw = raw || 'a'`, `UPDATE segments SET raw = raw`, `UPDATE segments SET notes_raw = 'a'`, `UPDATE segments SET notes = '[]'`,
		`UPDATE segments SET ayah_to = ayah_to WHERE surah_id = 1`, `DELETE FROM segments WHERE surah_id = 114`, `TRUNCATE segments`, `TRUNCATE text_versions CASCADE`,
		`TRUNCATE import_checks`, `DELETE FROM text_versions`, `DELETE FROM import_checks`,
		`INSERT INTO segments SELECT v.id, g.surah_id, g.ayah_from, g.ayah_to, g.raw, g.notes_raw, g.runs, g.notes, g.spoken, g.raw_sha256, g.spoken_sha256, g.spoken_without_added_sha256
			FROM segments g CROSS JOIN text_versions v WHERE v.state = 'checking' AND g.surah_id = 1 AND g.ayah_from = 1`,
		`INSERT INTO import_checks (text_version_id, position, kind, pattern, details) SELECT id, 999, 'copy', '', '{}' FROM text_versions`,
		`INSERT INTO text_versions (edition_id, state, file_key, file_bytes, file_sha256, retrieved_on, version, released_at, rules, passed_at, segment_count)
			SELECT edition_id, 'published', 'k', 1, repeat('1', 64), NOW(), '9', NOW(), 1, NOW(), 1 FROM text_versions LIMIT 1`,
		`INSERT INTO text_versions (edition_id, state, file_key, file_bytes, file_sha256, retrieved_on, version, released_at, rules) SELECT edition_id, 'building', 'k', 1, repeat('1', 64), NOW(), '9', NOW(), 1 FROM text_versions LIMIT 1`,
		`INSERT INTO text_versions (edition_id, file_key, file_bytes, file_sha256, retrieved_on, version, passed_at) SELECT edition_id, 'k', 1, repeat('1', 64), NOW(), '9', NOW() FROM text_versions LIMIT 1`,
		`UPDATE text_versions SET rules = 2`, `TRUNCATE surah_comparisons`, `DELETE FROM surah_comparisons`, `UPDATE surah_comparisons SET verdict = NULL`,
		`UPDATE surah_comparisons SET compared_with = 'another'`, `UPDATE surah_comparisons SET ayahs = '{1,2,3}'`,
		`INSERT INTO surah_comparisons (text_version_id, surah_id, ayahs) SELECT id, 1, '{1,2,7}' FROM text_versions WHERE state = 'checking'`,
		`UPDATE text_versions SET file_sha256 = repeat('0', 64)`, `UPDATE text_versions SET version = '2'`, `UPDATE text_versions SET released_at = NOW()`,
		`UPDATE text_versions SET segments_sha256 = ''`, `UPDATE text_versions SET edition_id = gen_random_uuid()`, `UPDATE text_versions SET rows_sha256 = ''`,
		`UPDATE text_versions SET state = 'draft' WHERE state = 'published'`, `UPDATE text_versions SET state = 'importing'`, `UPDATE text_versions SET state = 'refused', reason = 'r' WHERE state = 'published'`,
		`UPDATE text_versions SET state = 'building' WHERE state = 'checking'`, `UPDATE text_versions SET state = 'published' WHERE state = 'checking'`, `UPDATE text_versions SET state = 'draft' WHERE state = 'checking'`,
		`UPDATE text_versions SET state = 'withdrawn' WHERE state = 'published'`, // without a reason
		`UPDATE import_checks SET details = '{}'`, `UPDATE import_checks SET kind = 'copy'`, `UPDATE import_checks SET answer = '{}'`,
		`UPDATE import_checks SET reason = 'another' WHERE answer IS NOT NULL`, `UPDATE import_checks SET answer = NULL WHERE answer IS NOT NULL`,
	} {
		if _, err := a.Pool.Exec(t.Context(), sql); err == nil {
			t.Errorf("possible: %s", sql)
		}
	}
	// The setting of the purge opens nothing for a Source that may be used.
	tx, err := a.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(t.Context(), `SELECT set_config('qp.purging', id::TEXT, TRUE) FROM sources`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(t.Context(), `DELETE FROM segments`); err == nil {
		t.Error("the texts of an approved Source can be deleted")
	}
	_ = tx.Rollback(t.Context())
	if a.Rows(whole)[0][0] != before {
		t.Error("something changed")
	}

	// While its segments are made, only good ones are taken.
	for _, f := range findings(b, open, "") {
		answer(b, 200, f, fields{"answer": "accept"})
	}
	a.StopWorker()
	change(b, 200, open, "complete", nil)
	waits := imported(b, e, textstest.CSV("another", "1.0.2", "2026-03-10", textstest.Whole(3)))
	if _, err := a.Pool.Exec(t.Context(), `INSERT INTO import_checks (text_version_id, position, kind, pattern, details, answer, reason, answered_at) VALUES ($1, 1, 'copy', '', '{}', '{}', 'r', NOW())`, waits); err == nil {
		t.Error("a question that is answered before anybody saw it")
	}
	if _, err := a.Pool.Exec(t.Context(), `INSERT INTO import_checks (text_version_id, position, kind, pattern, details) VALUES ($1, 1, 'copy', '', '{}')`, waits); err != nil {
		t.Errorf("a question: %v", err)
	}
	good := map[string]string{"from": "1", "to": "1", "raw": "'Balo'", "notes": "''", "runs": `'[{"k": "text", "s": "Balo"}]'`, "spoken": "'Balo'", "for": "'Balo'"}
	row := func(change map[string]string) string {
		v := map[string]string{}
		for k, one := range good {
			v[k] = one
		}
		for k, one := range change {
			v[k] = one
		}
		return `('` + open + `', 1, ` + v["from"] + `, ` + v["to"] + `, ` + v["raw"] + `, ` + v["notes"] + `, ` + v["runs"] + `, '[]', ` + v["spoken"] + `,
			encode(sha256(convert_to(` + v["for"] + `, 'UTF8') || '\x00'::BYTEA), 'hex'), encode(sha256(convert_to('Balo', 'UTF8')), 'hex'), repeat('a', 64))`
	}
	try := func(rows ...string) error {
		tx, err := a.Pool.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(context.WithoutCancel(t.Context())) }()
		_, err = tx.Exec(t.Context(), `INSERT INTO segments VALUES `+strings.Join(rows, ", "))
		return err
	}
	if err := try(row(nil)); err != nil {
		t.Fatalf("the good one: %v", err)
	}
	for name, change := range map[string]map[string]string{
		"pieces that lose a letter":  {"runs": `'[{"k": "text", "s": "Bal"}]'`},
		"another text":               {"raw": "'Bala'", "runs": `'[{"k": "text", "s": "Bala"}]'`},
		"notes that nobody received": {"notes": "'Kemi'"},
		"another thing to read":      {"spoken": "'Bala'"},
		"nothing to read":            {"spoken": "''"},
		"backwards":                  {"from": "2"},
		"an Ayah that there is not":  {"to": "8"},
	} {
		if try(row(change)) == nil {
			t.Errorf("possible: %s", name)
		}
	}
	for name, sql := range map[string]string{
		"a Surah that is the same from the beginning": `(text_version_id, surah_id, ayahs, verdict, compared_with, compared_at) SELECT $1, 1, '{1,2,7}', 'same', 'x', NOW()`,
		"the same as one that nobody compared":        `(text_version_id, surah_id, ayahs, verdict, compared_with, compared_at, same_as) SELECT $1, 1, '{1,2,7}', 'same', 'x', NOW(), $1`,
	} {
		if _, err := a.Pool.Exec(t.Context(), `INSERT INTO surah_comparisons `+sql, open); err == nil {
			t.Errorf("possible: %s", name)
		}
	}
	if try(row(map[string]string{"to": "3"}), row(map[string]string{"from": "3", "to": "4"})) == nil {
		t.Error("two texts for one Ayah")
	}
	// And only all of them make a text.
	tx, err = a.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(t.Context())) }()
	if _, err := tx.Exec(t.Context(), `INSERT INTO segments VALUES `+row(nil)); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(t.Context(), `UPDATE text_versions SET state = 'draft', passed_at = NOW(), segment_count = 1 WHERE id = $1`, open); err == nil {
		t.Error("a text with one Ayah")
	}
}

// The database and the program agree about what a character is that nobody can see.
func TestWhatNobodyCanSee(t *testing.T) {
	a := apptest.Start(t)
	for _, r := range a.Rows(`SELECT c::TEXT FROM generate_series(1, 1114111) c WHERE c NOT BETWEEN 55296 AND 57343 AND NOT is_visible(chr(c))`) {
		var c rune
		if _, err := fmt.Sscan(r[0], &c); err != nil {
			t.Fatal(err)
		}
		if _, err := texts.NewSegment(texts.Key{Surah: 1, Ayah: 1}, 1, string(c), "", []texts.TextRun{{Kind: "text", Text: string(c)}}, nil); err == nil {
			t.Errorf("U+%04X is nothing to the database, and something to the program", c)
		}
	}
	seen := a.Rows(`SELECT string_agg(chr(c), '' ORDER BY c) FROM generate_series(1, 1114111) c WHERE c NOT BETWEEN 55296 AND 57343 AND is_visible(chr(c))`)[0][0]
	n := 0
	for _, c := range seen {
		n++
		if _, err := texts.NewSegment(texts.Key{Surah: 1, Ayah: 1}, 1, string(c), "", []texts.TextRun{{Kind: "text", Text: string(c)}}, nil); err != nil {
			t.Errorf("U+%04X: %v", c, err)
		}
	}
	if n < 1_000_000 {
		t.Errorf("only %d characters were tried", n)
	}
}

// A crash in the middle leaves the state before, and a second start does no harm.
func TestACrashInTheMiddle(t *testing.T) {
	var told atomic.Int32
	var fails atomic.Bool
	a, b, _, e := withEdition(t, fx.Decorate(func() catalog.Withdrawals { return spy{&told, &fails} }))
	file := textstest.CSV("invented", "1.0.0", "2026-01-10", textstest.Whole(1))
	a.StopWorker()

	// Without the last step of the transaction nothing is there, and the next try works.
	fails.Store(true)
	if p := b.Upload(500, importing(e), file); a.Count(`SELECT COUNT(*) FROM text_versions`)+a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'text_import'`) != 0 {
		t.Errorf("something is left behind: %v", p)
	}
	fails.Store(false)
	id := imported(b, e, file)
	for range 3 {
		b.Upload(200, importing(e), file)
	}
	jobs := func() int {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'text_import' AND state = 'available'`)
	}
	if jobs() != 1 {
		t.Errorf("%d jobs", jobs())
	}
	// Each text has its own, also while another one waits.
	other := imported(b, e, textstest.CSV("invented", "1.0.1", "2026-02-10", textstest.Whole(2)))
	if jobs() != 2 {
		t.Errorf("%d jobs for two texts", jobs())
	}
	change(b, 200, other, "refuse", fields{"reason": "r"})
	a.Exec(`DELETE FROM river_job WHERE args ->> 'text_version_id' = $1`, other)
	failed := func() bool {
		return a.Count(`SELECT COALESCE(MAX(attempt), 0) FROM river_job WHERE kind = 'text_import' AND state <> 'completed'`) > 1
	}
	fails.Store(true)
	a.StartWorker()
	eventually(t, "the job fails", failed)
	if n := a.Count(`SELECT COUNT(*) FROM import_checks`); n != 0 || text(b, id)["state"] != "importing" {
		t.Errorf("%d findings of a check that failed", n)
	}
	a.StopWorker()
	fails.Store(false)
	a.Exec(`DELETE FROM river_job`) // it gets lost, and the job of each day finds it
	var svc *catalog.Service
	stop := a.Process(fx.Populate(&svc))
	for range 2 {
		if err := svc.RestartImports(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	if jobs() != 1 {
		t.Errorf("%d jobs after that of the day", jobs())
	}
	stop()
	a.StartWorker()
	waitFor(b, id, "checking")
	answer(b, 200, findings(b, id, "")[0], fields{"answer": "accept"})
	a.StopWorker()
	change(b, 200, id, "complete", nil)
	fails.Store(true)
	a.StartWorker()
	eventually(t, "the job fails", failed)
	if n := a.Count(`SELECT COUNT(*) FROM segments`); n != 0 || text(b, id)["state"] != "building" {
		t.Errorf("%d segments of a text that is not made", n)
	}
	fails.Store(false)
	waitFor(b, id, "draft")
	// The same jobs once more, late.
	a.Exec(`INSERT INTO river_job (kind, args, max_attempts, state, queue, priority) SELECT kind, args, 3, 'available', 'default', 1 FROM river_job WHERE kind = 'text_import' AND state = 'completed'`)
	eventually(t, "they are done", func() bool {
		return jobs() == 0 && a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'text_import' AND state = 'running'`) == 0
	})
	if a.Count(`SELECT COUNT(*) FROM segments`) != 6236 || text(b, id)["state"] != "draft" || a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'text_version.build'`) != 1 {
		t.Error("a job that came twice did something twice")
	}
}

func TestSeveralImportsAtOnce(t *testing.T) {
	a, b, _, e := withEdition(t)
	file := textstest.CSV("invented", "1.0.0", "2026-01-10", textstest.Whole(1))
	var fresh atomic.Int32
	var wg sync.WaitGroup
	for range 3 { // more would be too many uploads at once
		wg.Go(func() {
			one := b.Clone()
			one.ActAs(b)
			if one.Upload(200, importing(e), file)["already_there"] == false {
				fresh.Add(1)
			}
		})
	}
	wg.Wait()
	if fresh.Load() != 1 || a.Count(`SELECT COUNT(*) FROM text_versions`) != 1 {
		t.Errorf("%d of three took it as new", fresh.Load())
	}
}

// A text of which one letter changed behind everybody's back is served to nobody (contracts, 4).
func TestATextThatChangedOnTheDisk(t *testing.T) {
	a, b, _, e := withEdition(t)
	rows := textstest.Whole(1)
	textstest.Set(rows, 3, 2, func(r *textstest.Ayah) { r.Text, r.Notes = "Balo[1] [kemi] doru vani tesi moka.", "[1] Lomi dera." })
	id := drafted(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", rows))
	published(a, b, id)
	var svc *catalog.Service
	a.Process(fx.Populate(&svc))
	check := func() string {
		t.Helper()
		if err := svc.CheckTexts(t.Context()); err != nil {
			t.Fatal(err)
		}
		return text(b, id)["state"].(string)
	}
	a.Exec(`UPDATE text_versions SET checked_at = '2026-01-01'`)
	if check() != "published" || strings.HasPrefix(text(b, id)["checked_at"].(string), "2026-01-01") {
		t.Fatal("a good text")
	}
	behind := func(sql string) {
		t.Helper()
		withoutTriggers(t, a, sql)
	}
	a.Exec(`DROP TABLE IF EXISTS kept_segments`)
	a.Exec(`CREATE TABLE kept_segments AS SELECT * FROM segments`)
	t.Cleanup(func() { a.Pool.Exec(context.Background(), `DROP TABLE kept_segments`) }) //nolint:errcheck // the next run drops it as well
	const here = ` WHERE surah_id = 3 AND ayah_from = 2`
	for name, sql := range map[string]string{
		// Each keeps the constraints, as whoever knows them would.
		"a letter, with its fingerprint": `UPDATE segments SET raw = replace(raw, 'moka', 'mok'), runs = replace(runs::TEXT, 'moka', 'mok')::JSONB,
			raw_sha256 = encode(sha256(convert_to(replace(raw, 'moka', 'mok'), 'UTF8') || '\x00'::BYTEA || convert_to(notes_raw, 'UTF8')), 'hex')` + here,
		"what is read":               `UPDATE segments SET spoken = spoken || 'a', spoken_sha256 = encode(sha256(convert_to(spoken || 'a', 'UTF8')), 'hex')` + here,
		"a note":                     `UPDATE segments SET notes = replace(notes::TEXT, 'dera', 'der')::JSONB` + here,
		"a note that is gone":        `UPDATE segments SET notes = '[]'` + here,
		"an added word":              `UPDATE segments SET runs = replace(runs::TEXT, '"added"', '"text"')::JSONB` + here,
		"without the added words":    `UPDATE segments SET spoken_without_added_sha256 = spoken_sha256` + here,
		"an Ayah that is gone":       `DELETE FROM segments` + here,
		"a joined passage":           `DELETE FROM segments WHERE surah_id = 3 AND ayah_from = 3; UPDATE segments SET ayah_to = 3` + here,
		"notes that nobody can read": `UPDATE segments SET notes = '{"a": 1}'` + here,
		"two that changed places": `UPDATE segments g SET raw = o.raw, notes_raw = o.notes_raw, runs = o.runs, notes = o.notes, spoken = o.spoken, raw_sha256 = o.raw_sha256, spoken_sha256 = o.spoken_sha256,
			spoken_without_added_sha256 = o.spoken_without_added_sha256 FROM segments o WHERE (g.surah_id, o.surah_id) = (3, 3) AND (g.ayah_from, o.ayah_from) IN ((2, 3), (3, 2))`,
	} {
		behind(sql)
		if state := check(); state != "withdrawn" {
			t.Errorf("%s: it is %s", name, state)
		}
		if v := text(b, id); v["decided_by"] != nil || !strings.HasPrefix(v["reason"].(string), "it is not as it was imported: ") {
			t.Errorf("%s: %v", name, v)
		}
		if p := change(b, 409, id, "publish", nil); p["code"] != "text_damaged" {
			t.Errorf("%s: %v", name, p)
		}
		behind(`DELETE FROM segments`)
		behind(`INSERT INTO segments SELECT * FROM kept_segments`)
		change(b, 200, id, "publish", nil) // it is as it was
	}
	if n := a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'text_version.check_fail' AND actor_kind = 'system'`); n != 10 {
		t.Errorf("%d of 10 stand in the audit log", n)
	}
}

func TestTheTextsAreCheckedEachDay(t *testing.T) {
	a, b, _, e := withEdition(t)
	drafted(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", textstest.Whole(1)))
	a.Exec(`UPDATE text_versions SET checked_at = '2026-01-01'`)
	a.Exec(`DELETE FROM river_job`)
	stop := a.Process(queue.Worker)
	eventually(t, "it was checked", func() bool { return a.Count(`SELECT COUNT(*) FROM text_versions WHERE checked_at > '2026-02-01'`) == 1 })
	stop()
}

// What is missing before a text is published, all at once (contracts, 1).
func TestPublishingAText(t *testing.T) {
	a, b := staff(t)
	ingested(t, a)
	s := newSource(b, "example-press")
	e := newEdition(b, s, "the-meanings")
	id := drafted(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", textstest.Whole(1)))
	tr := b.Send(200, "GET", "/v1/admin/editions/"+e, nil)["translator_id"].(string)
	b.Send(200, "POST", "/v1/admin/translators/"+tr+"/disable", nil)
	missing := func(want ...string) {
		t.Helper()
		p := change(b, 422, id, "publish", nil)
		if got := problems(p); p["code"] != "permission_missing" || !slices.Equal(got, want) {
			t.Errorf("missing: %q, want %q", got, want)
		}
	}
	missing("permission.text_display", "source.approval", "text.comparison", "translator.enabled")
	compared(a, id)
	b.Send(200, "POST", "/v1/admin/sources/"+s+"/approve", fields{"criteria": met, "reason": "r"})
	missing("permission.text_display", "translator.enabled")
	b.Send(200, "POST", "/v1/admin/translators/"+tr+"/enable", nil)
	b.Send(200, "POST", "/v1/admin/editions/"+e+"/demo", nil)
	missing("permission.text_display") // the demo is for a demo installation
	b.Send(200, "POST", "/v1/admin/editions/"+e+"/disable", nil)
	missing("edition.state", "permission.text_display")
	b.Send(200, "POST", "/v1/admin/editions/"+e+"/enable", nil)
	latest := permit(b, s, fields{"only_while_text_is_latest": true})["id"].(string)
	// The text comes first, and then its Edition, which is nothing without one.
	edition := func(want int) fields { return b.Send(want, "POST", "/v1/admin/editions/"+e+"/publish", nil) }
	if p := edition(422); p["code"] != "permission_missing" || !slices.Equal(problems(p), []string{"edition.text"}) {
		t.Errorf("an Edition without a text: %v", p)
	}

	// A permission that holds for the newest text only, and a newer one is there.
	rows := textstest.Whole(1)
	textstest.Set(rows, 100, 1, func(r *textstest.Ayah) { r.Text += " Kemi." })
	newer := drafted(b, e, textstest.CSV("invented", "1.0.1", "2026-02-10", rows))
	missing("permission.text_display")
	published(a, b, newer)
	b.Send(200, "POST", "/v1/admin/permission-records/"+latest+"/withdraw", fields{"reason": "r"})
	permit(b, s, nil)
	change(b, 200, id, "publish", nil) // two versions, side by side
	change(b, 200, id, "withdraw", fields{"reason": "r"})
	change(b, 200, newer, "withdraw", fields{"reason": "r"})
	edition(422) // one that was withdrawn is none
	change(b, 200, newer, "publish", nil)
	edition(200)
	// Its state stays when the last text goes: whoever offers it asks for the text as well.
	if v := change(b, 200, newer, "withdraw", fields{"reason": "r"}); v["state"] != "withdrawn" || b.Send(200, "GET", "/v1/admin/editions/"+e, nil)["state"] != "published" {
		t.Errorf("%v", v)
	}

	// In a demo installation the demo is enough, and no permission is needed yet.
	a.Exec(`ALTER TABLE installation DISABLE TRIGGER USER`)
	a.Exec(`UPDATE installation SET mode = 'demo'`)
	t.Cleanup(func() {
		for _, sql := range []string{`UPDATE installation SET mode = 'public'`, `ALTER TABLE installation ENABLE TRIGGER USER`} {
			if _, err := a.Pool.Exec(context.Background(), sql); err != nil {
				t.Error(err)
			}
		}
	})
	other := approvedSource(b, "other-press")
	shown := newEdition(b, other, "only-shown")
	id = drafted(b, shown, textstest.CSV("shown", "1.0.0", "2026-01-10", textstest.Whole(2)))
	compared(a, id)
	missing("permission.text_display")
	b.Send(200, "POST", "/v1/admin/editions/"+shown+"/demo", nil)
	change(b, 200, id, "publish", nil)
}

// S15: what counts as the newest text, for one Surah and for all.
func TestTheNewestText(t *testing.T) {
	a, b, _, e := withEdition(t)
	latest := func(id string, surah int) string {
		of := "NULL"
		if surah > 0 {
			of = fmt.Sprint(surah)
		}
		return a.Rows(fmt.Sprintf(`SELECT text_is_latest('%s', %s::SMALLINT)::TEXT`, id, of))[0][0]
	}
	rows := textstest.Whole(1)
	textstest.Set(rows, 3, 2, func(r *textstest.Ayah) { r.Text, r.Notes = "Balo[1] kemi doru vani tesi moka.", "[1] Lomi." })
	id := drafted(b, e, textstest.CSV("invented", "2.0.0", "2026-03-10", rows))
	// Imported later, and released earlier: it is the older one.
	textstest.Set(rows, 2, 5, func(r *textstest.Ayah) { r.Text, r.Notes = "Kemi balo doru vani tesi moka velu.", "" })
	textstest.Set(rows, 3, 2, func(r *textstest.Ayah) { r.Text, r.Notes = "Balo[1] kemi doru vani tesi moka.", "[1] Dera." })
	older := drafted(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", rows))
	for _, c := range []struct {
		id    string
		surah int
		want  string
	}{{id, 0, "true"}, {id, 2, "true"}, {older, 0, "false"}, {older, 2, "false"}, {older, 3, "false"}, {older, 1, "true"}, {uuid.NewString(), 0, "false"}} {
		if got := latest(c.id, c.surah); got != c.want {
			t.Errorf("Surah %d of %s: %s, want %s", c.surah, c.id, got, c.want)
		}
	}
	// One that is not checked yet is not the newest, and one that was refused never.
	textstest.Set(rows, 1, 1, func(r *textstest.Ayah) { r.Text = "Doru vani tesi moka." })
	third := drafted(b, e, textstest.CSV("invented", "3.0.0", "2026-04-10", rows))
	if latest(id, 0) != "false" || latest(third, 0) != "true" || latest(id, 4) != "true" || latest(id, 3) != "false" || latest(id, 1) != "false" {
		t.Error("after a newer one")
	}
	change(b, 200, third, "refuse", fields{"reason": "r"})
	if latest(id, 0) != "true" || latest(third, 0) != "false" {
		t.Error("after it was refused")
	}

	// S98: words and notes have to be the same, and nothing else. Staff are told the same.
	for n, c := range []struct{ text, notes, change, want string }{
		{"Balo[1]  kemi doru vani tesi moka.", "[1] Lomi.", "text", "true"},
		{"Balo[1]  kemi doru vani tesi moka.", "[1] Dera.", "text", "false"},
		{"Balo[1] kemi doru vani tesi moka.", "[1] Dera.", "notes", "false"},
		{"Balo[1] kemi doru vani tesi velu.", "[1] Lomi.", "spoken", "false"},
	} {
		rows := textstest.Whole(1)
		textstest.Set(rows, 3, 2, func(r *textstest.Ayah) { r.Text, r.Notes = c.text, c.notes })
		one := drafted(b, e, textstest.CSV("invented", fmt.Sprint("1.0.", n+1), "2026-01-11", rows))
		all := b.Send(200, "GET", "/v1/admin/text-versions/"+one+"/comparison?before="+id, nil)
		if total := all["total"].(fields); total[c.change] != 1.0 || total["spoken"].(float64)+total["text"].(float64)+total["notes"].(float64) != 1 {
			t.Errorf("%v: %v", c, total)
		}
		if got := fmt.Sprint(latest(one, 0), " ", latest(one, 3), " ", all["same_words_and_notes"]); got != c.want+" "+c.want+" "+c.want {
			t.Errorf("%v: %s", c, got)
		}
	}
}

func TestComparingTwoVersions(t *testing.T) {
	_, b, _, e := withEdition(t)
	rows := textstest.Whole(1)
	set := func(surah, number int16, text, notes string) {
		textstest.Set(rows, surah, number, func(r *textstest.Ayah) { r.Text, r.Notes = text, notes })
	}
	set(2, 7, "Balo[1] kemi doru vani tesi moka.", "[1] Lomi.")
	set(2, 8, "Balo kemi doru vani tesi moka lume.", "")
	set(3, 9, "Balo kemi doru vani tesi moka rane.", "")
	set(4, 2, "Balo kemi [doru] vani tesi moka seno.", "")
	before := drafted(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", rows))
	set(2, 7, "Balo[1] kemi doru vani tesi moka.", "[1] Dera.") // only a note
	set(2, 8, "Balo kemi doru vana tesi moka lume.", "")        // a word
	set(3, 9, "Balo  kemi doru vani tesi moka rane.", "")       // a blank
	set(4, 2, "Balo kemi [dora] vani tesi moka seno.", "")      // an added word
	after := drafted(b, e, textstest.CSV("invented", "1.0.1", "2026-02-10", rows))

	at := "/v1/admin/text-versions/" + after
	began := time.Now()
	c := b.Send(200, "GET", at+"/comparison?before="+before, nil)
	took := time.Since(began)
	t.Logf("compared in %s", took)
	if took > 3*time.Second {
		t.Errorf("%s for one comparison", took)
	}
	if got := fmt.Sprint(c["total"], c["surahs"]); got != "map[notes:1 spoken:2 surah:0 text:1] [map[notes:1 spoken:1 surah:2 text:0] map[notes:0 spoken:0 surah:3 text:1] map[notes:0 spoken:1 surah:4 text:0]]" {
		t.Errorf("%s", got)
	}
	list := listOf(b, at+"/changes?before="+before)
	var got []string
	for _, i := range list {
		got = append(got, fmt.Sprint(i["surah"], ":", i["ayah_from"], " ", i["change"], " ", i["with_added_differs"], " ", i["without_added_differs"]))
	}
	if want := []string{"2:7 notes false false", "2:8 spoken true true", "3:9 text false false", "4:2 spoken true false"}; !slices.Equal(got, want) {
		t.Errorf("%q, want %q", got, want)
	}
	raw, err := json.Marshal(list[1]["words"])
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != `[{"op":"same","text":"Balo kemi doru "},{"op":"removed","text":"vani"},{"op":"added","text":"vana"},{"op":"same","text":" tesi moka lume."}]` {
		t.Errorf("%s", raw)
	}
	for query, want := range map[string]int{"&surah=2": 2, "&change=spoken": 2, "&surah=2&change=notes": 1, "&limit=3&offset=3": 1, "&surah=114": 0} {
		if n := len(listOf(b, at+"/changes?before="+before+query)); n != want {
			t.Errorf("%s: %d, want %d", query, n, want)
		}
	}
	if c := b.Send(200, "GET", at+"/comparison?before="+after, nil); fmt.Sprint(c["surahs"]) != "[]" {
		t.Errorf("a text compared with itself: %v", c)
	}
	// Only two texts of one Edition, which are both there.
	foreign := drafted(b, newEdition(b, approvedSource(b, "other-press"), "of-another"), textstest.CSV("foreign", "1.0.0", "2026-01-10", textstest.Whole(2)))
	b.Refused(422, "validation_failed", "GET", at+"/comparison?before="+foreign, nil)
	textstest.Set(rows, 1, 1, func(r *textstest.Ayah) { r.Text = "Doru <i> vani tesi moka." })
	open := imported(b, e, textstest.CSV("invented", "1.0.2", "2026-03-10", rows))
	waitFor(b, open, "checking")
	b.Refused(409, "wrong_state", "GET", at+"/comparison?before="+open, nil)
}

// SRC-19: with its Source a text goes, and everything that was asked about it.
func TestPurgingTakesTheTexts(t *testing.T) {
	a, b, s, e := withEdition(t)
	other := newEdition(b, approvedSource(b, "other-press"), "of-another")
	rows := textstest.Whole(1)
	textstest.Set(rows, 2, 11, func(r *textstest.Ayah) { r.Text, r.Notes = "Balo zorvanik [1 doru vani tesi moka.", "[1] Zorvanik." })
	file := textstest.CSV("invented", "1.0.0-zorvanik", "2026-01-10", rows)
	id := imported(b, e, file)
	waitFor(b, id, "checking")
	answer(b, 200, findings(b, id, "&kind=identity")[0], fields{"answer": "accept", "reason": "The word zorvanik is theirs."})
	reading := findings(b, id, "&kind=reading")[0]
	answer(b, 200, reading, fields{"answer": "read", "runs": []any{
		fields{"k": "text", "s": "Balo zorvanik "}, fields{"k": "note", "s": "[1"}, fields{"k": "text", "s": " doru vani tesi moka."}}})
	change(b, 200, id, "complete", nil)
	waitFor(b, id, "draft")
	// Files that cannot be used repeat what stands in them.
	for i, bad := range [][]byte{
		bytes.Replace(file, []byte("18,2,11,"), []byte("18,zorvanik,11,"), 1),
		bytes.Replace(file, []byte("Translation of"), []byte("Translation \xE9of"), 1),
	} {
		one := b.Upload(200, importing(e)+fmt.Sprint("&version=", i), bad)["text_version"].(fields)["id"].(string)
		eventually(t, "it cannot be used", func() bool { return text(b, one)["state"] == "refused" })
	}
	if left := traces(a, "zorvanik"); left["text_versions"] < 2 || left["segments"] == 0 || left["import_checks"] == 0 {
		t.Fatalf("this proves nothing: %v", left)
	}
	kept := drafted(b, other, textstest.CSV("another", "1.0.0", "2026-01-10", textstest.Whole(2)))
	published(a, b, id)
	at := "/v1/admin/sources/" + s
	b.Send(200, "POST", at+"/withdraw", fields{"reason": "They declined."})
	if show := b.Send(200, "GET", at+"/purge", nil); show["files"] != 3.0 || fmt.Sprint(show["tables"].([]any)[7:11]) !=
		"[map[effect:deleted rows:114 table:surah_comparisons] map[effect:deleted rows:6236 table:segments] map[effect:deleted rows:2 table:import_checks] map[effect:deleted rows:3 table:text_versions]]" {
		t.Errorf("what would go: %v", show)
	}
	if text(b, id)["state"] != "published" {
		t.Error("the look changed something")
	}
	a.StopWorker()
	b.Send(200, "POST", at+"/purge", fields{"slug": "example-press"})
	b.Send(404, "GET", "/v1/admin/text-versions/"+id, nil)
	if p := b.Upload(409, importing(e), file); p["code"] != "source_purged" && p["code"] != "wrong_state" {
		t.Errorf("%v", p)
	}
	if p := b.Upload(409, "/v1/admin/editions/"+e+"/text-mappings", mappingOfAll()); p["code"] != "source_purged" && p["code"] != "wrong_state" {
		t.Errorf("%v", p)
	}
	// A job that comes late ends, and is not tried again.
	a.Exec(`INSERT INTO river_job (kind, args, max_attempts, state, queue, priority) VALUES ('text_import', jsonb_build_object('text_version_id', $1::TEXT, 'step', 'importing'), 3, 'available', 'default', 1)`, id)
	a.StartWorker()
	eventually(t, "the job ends", func() bool {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'text_import' AND state = 'cancelled'`) == 1
	})
	eventually(t, "the purge is finished", func() bool { return b.Send(200, "GET", at, nil)["purged_at"] != nil })
	if n := a.Count(`SELECT COUNT(*) FROM segments`); n != 6236 {
		t.Errorf("%d segments are left", n)
	}
	text(b, kept)
	if left := traces(a, "zorvanik"); len(left) != 0 {
		t.Errorf("a word of the translation still stands in %v", left)
	}
	if n := a.Count(`SELECT COUNT(*) FROM river_job j WHERE to_jsonb(j)::TEXT ILIKE '%zorvanik%'`); n != 0 {
		t.Errorf("and in %d jobs", n)
	}
	files := 0
	for f, err := range a.JobFiles.List(t.Context(), storage.Private, catalog.TextFiles(uuid.MustParse(e))) {
		if err != nil {
			t.Fatal(err)
		}
		files++
		t.Errorf("a file is left: %v", f)
	}
}

func mappingOfAll() []byte {
	var out strings.Builder
	out.WriteString("surah,ayah,standard_surah,standard_from,standard_to\n")
	for _, r := range textstest.Whole(1) {
		fmt.Fprintf(&out, "%d,%d,%d,%d,%d\n", r.Surah, r.Number, r.Surah, r.Number, r.Number)
	}
	return []byte(out.String())
}

// ADM-12: each decision about a text is told and logged once, or nothing happens.
func TestEveryDecisionAboutATextIsToldAndLogged(t *testing.T) {
	var told atomic.Int32
	var fails atomic.Bool
	a, b, _, e := withEdition(t, fx.Decorate(func() catalog.Withdrawals { return spy{&told, &fails} }))
	rows := textstest.Whole(1)
	textstest.Set(rows, 1, 1, func(r *textstest.Ayah) { r.Text = "Doru <i> vani tesi moka." })
	id := imported(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", rows))
	waitFor(b, id, "checking")
	finding, markup := findings(b, id, "&kind=identity")[0]["id"].(string), findings(b, id, "&kind=markup")[0]
	at := "/text-versions/" + id
	why := fields{"reason": "r"}
	steps := []struct {
		operation, path string
		body            any
		then            string
	}{
		{"answer-text-finding", "/text-findings/" + finding + "/answer", fields{"answer": "accept", "reason": "r"}, ""},
		{"answer-alike-text-findings", at + "/answers", fields{"kind": "markup", "pattern": markup["pattern"], "count": 1, "reason": "r"}, ""},
		{"complete-text-check", at + "/complete", nil, "draft"},
		{"compare-surah-of-text", at + "/surahs/1/comparison", fields{"verdict": "same", "compared_with": "p"}, ""},
		{"publish-text-version", at + "/publish", nil, ""},
		{"withdraw-text-version", at + "/withdraw", why, ""},
		{"refuse-text-version", at + "/refuse", why, ""},
	}
	if len(steps) != len(decisionsAboutTexts) {
		t.Errorf("%d steps for %d operations", len(steps), len(decisionsAboutTexts))
	}
	everything := `SELECT md5(string_agg(t, '')) FROM (SELECT x::TEXT AS t FROM text_versions x UNION ALL SELECT x::TEXT FROM import_checks x UNION ALL SELECT x::TEXT FROM surah_comparisons x UNION ALL SELECT x::TEXT FROM segments x
		UNION ALL SELECT x::TEXT FROM audit_log x UNION ALL SELECT id::TEXT FROM river_job WHERE kind = 'text_import' ORDER BY 1) y`
	for _, step := range steps {
		if step.operation == "publish-text-version" {
			compared(a, id)
		}
		a.StopWorker()
		before := a.Rows(everything)[0][0]
		fails.Store(true)
		if status, p := b.Do("POST", "/v1/admin"+step.path, step.body); status != 500 {
			t.Errorf("%s: %d %v, though Withdrawals failed", step.operation, status, p)
		}
		if a.Rows(everything)[0][0] != before {
			t.Errorf("%s left something behind", step.operation)
		}
		fails.Store(false)
		logged := a.Count(`SELECT COUNT(*) FROM audit_log`)
		told.Store(0)
		b.Send(200, "POST", "/v1/admin"+step.path, step.body)
		if told.Load() != 1 {
			t.Errorf("%s told Withdrawals %d times", step.operation, told.Load())
		}
		if n := a.Count(`SELECT COUNT(*) FROM audit_log`) - logged; n != 1 {
			t.Errorf("%s wrote %d rows into the audit log", step.operation, n)
		}
		if n := a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = $1 AND actor_user_id IS NOT NULL AND subject_id IS NOT NULL
			AND subject_type = split_part($1, '.', 1) AND changes <> '{}' AND created_at = (SELECT MAX(created_at) FROM audit_log)`, decisionsAboutTexts[step.operation]); n != 1 {
			t.Errorf("%s did not log %s", step.operation, decisionsAboutTexts[step.operation])
		}
		a.StartWorker()
		if step.then != "" {
			waitFor(b, id, step.then)
		}
	}
}
