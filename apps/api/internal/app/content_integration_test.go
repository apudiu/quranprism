//go:build integration

package app_test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/content"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// startWithText is the API with a freshly ingested text.
func startWithText(t *testing.T) *apptest.App {
	t.Helper()
	a := apptest.Start(t)
	behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs, arabic_sources`)
	done, err := content.Ingest(t.Context(), a.Pool)
	if err != nil {
		t.Fatal(err)
	}
	if done.Surahs != 114 || done.Ayahs != 6236 || done.Names != 114*5 || done.SajdahNotes != 15 {
		t.Fatalf("%+v", done)
	}
	return a
}

// behindTheTriggers is somebody with full rights on the database, or a disk that fails.
func behindTheTriggers(a *apptest.App, statement string) {
	for _, s := range []string{
		`ALTER TABLE ayahs DISABLE TRIGGER USER`, `ALTER TABLE surahs DISABLE TRIGGER USER`,
		statement,
		`ALTER TABLE ayahs ENABLE TRIGGER USER`, `ALTER TABLE surahs ENABLE TRIGGER USER`,
	} {
		a.Exec(s)
	}
}

func get(t *testing.T, a *apptest.App, want int, path string) apptest.Fields {
	t.Helper()
	return a.Browser().Send(want, "GET", path, nil)
}

func items(t *testing.T, f apptest.Fields) []apptest.Fields {
	t.Helper()
	raw, _ := json.Marshal(f["items"])
	var out []apptest.Fields
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// The acceptance list of docs/prd/content.md.
func TestReadingTheText(t *testing.T) {
	a := startWithText(t)

	surahs := items(t, get(t, a, 200, "/v1/surahs"))
	if len(surahs) != 114 {
		t.Fatalf("%d Surahs", len(surahs))
	}
	orders := map[any]bool{}
	for i, s := range surahs {
		id := i + 1
		for _, field := range []string{"name_arabic", "name", "meaning", "revelation_place"} {
			if s[field] == "" || s[field] == nil {
				t.Errorf("Surah %d has no %s", id, field)
			}
		}
		orders[s["revelation_order"]] = true
		if s["id"] != float64(id) || s["ayah_count"].(float64) < 3 || s["meaning_reviewed"] != false {
			t.Errorf("%v", s)
		}
		if prefix := id != 1 && id != 9; s["bismillah_prefix"] != prefix || (s["bismillah"] != nil) != prefix {
			t.Errorf("Surah %d: bismillah_prefix %v", id, s["bismillah_prefix"])
		}
	}
	if len(orders) != 114 {
		t.Errorf("%d places in the order of revelation", len(orders))
	}

	bismillah := surahs[1]["bismillah"].(string)
	first := func(surah int) string {
		return get(t, a, 200, fmt.Sprintf("/v1/surahs/%d/ayahs/1", surah))["text"].(string)
	}
	if first(1) != bismillah {
		t.Error("1:1 is not the Bismillah")
	}
	for _, surah := range []int{2, 9, 95, 97} {
		if strings.HasPrefix(first(surah), bismillah[:8]) {
			t.Errorf("%d:1 begins with a Bismillah", surah)
		}
	}
	if surahs[94]["bismillah"] == bismillah || surahs[96]["bismillah"] != surahs[94]["bismillah"] {
		t.Error("95 and 97 have a Bismillah of their own")
	}

	ayahs, sajdahs := 0, map[string][]any{}
	for _, s := range surahs {
		path := fmt.Sprintf("/v1/surahs/%v/ayahs", s["id"])
		answer := get(t, a, 200, path)
		if answer["bismillah"] != s["bismillah"] || answer["source"].(apptest.Fields)["url"] != "https://tanzil.net" {
			t.Errorf("%s: %v, %v", path, answer["bismillah"], answer["source"])
		}
		list := items(t, answer)
		if len(list) != int(s["ayah_count"].(float64)) {
			t.Errorf("%s: %d Ayahs", path, len(list))
		}
		for i, x := range list {
			ayahs++
			juz, hizb := x["juz"].(float64), x["hizb"].(float64)
			if x["number"] != float64(i+1) || x["ordinal"] != float64(ayahs) || juz < 1 || juz > 30 || hizb < 1 || hizb > 60 {
				t.Errorf("%s: %v", path, x)
			}
			if sajdah, ok := x["sajdah"].(apptest.Fields); ok {
				sajdahs[fmt.Sprintf("%v:%v", x["surah"], x["number"])] = sajdah["not_counted_by"].([]any)
				if sajdah["reviewed"] != false {
					t.Errorf("%s: %v", path, sajdah)
				}
			}
		}
	}
	if ayahs != 6236 || len(sajdahs) != 15 || len(sajdahs["22:77"]) == 0 || len(sajdahs["38:24"]) == 0 {
		t.Errorf("%d Ayahs, sajdahs %v", ayahs, sajdahs)
	}

	juz := items(t, get(t, a, 200, "/v1/juz"))
	total, ends := 0.0, juz[29]
	for _, j := range juz {
		total += j["ayah_count"].(float64)
	}
	if len(juz) != 30 || total != 6236 || juz[0]["ayah_to"] != 141.0 || juz[1]["ayah_from"] != 142.0 ||
		ends["surah_from"] != 78.0 || ends["surah_to"] != 114.0 || ends["ayah_to"] != 6.0 {
		t.Errorf("%v", juz)
	}
}

func TestMeaningsByLanguage(t *testing.T) {
	a := startWithText(t)
	seen := map[any]bool{}
	for _, lang := range []string{"en", "fr", "zh-Hans", "fa", "bn"} {
		s := get(t, a, 200, "/v1/surahs/2?lang="+lang)
		seen[s["meaning"]] = true
		if s["name"] != "Al-Baqarah" || items(t, get(t, a, 200, "/v1/surahs?lang="+lang))[1]["meaning"] != s["meaning"] {
			t.Errorf("%s: %v", lang, s)
		}
	}
	if len(seen) != 5 || seen[""] {
		t.Errorf("%v", seen)
	}
	if s := get(t, a, 200, "/v1/surahs/2"); s["meaning"] != "The Cow" {
		t.Errorf("without a language: %v", s["meaning"])
	}
	b := a.Browser()
	b.Refused(422, "validation_failed", "GET", "/v1/surahs?lang=xx", nil)
	b.Refused(404, "surah_not_found", "GET", "/v1/surahs/115", nil)
	b.Refused(404, "surah_not_found", "GET", "/v1/surahs/0/ayahs", nil)
	b.Refused(404, "ayah_not_found", "GET", "/v1/surahs/1/ayahs/8", nil)
	b.Refused(404, "ayah_not_found", "GET", "/v1/surahs/2/ayahs/0", nil)
}

func TestCachingOfTheText(t *testing.T) {
	a := startWithText(t)
	ask := func(path, etag string) (*http.Response, int) {
		req, _ := http.NewRequestWithContext(t.Context(), "GET", a.URL+path, nil)
		req.Header.Set("Origin", "https://anybody.test")
		if etag != "" {
			req.Header.Set("If-None-Match", etag)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = res.Body.Close() }()
		body, _ := io.ReadAll(res.Body)
		return res, len(body)
	}
	for _, path := range []string{"/v1/surahs", "/v1/surahs/2", "/v1/surahs/2/ayahs", "/v1/surahs/2/ayahs/255", "/v1/juz"} {
		res, size := ask(path, "")
		etag := res.Header.Get("ETag")
		if res.StatusCode != 200 || size == 0 || etag == "" || res.Header.Get("Cache-Control") != "public, max-age=86400" ||
			res.Header.Get("Access-Control-Allow-Origin") != "*" || res.Header.Get("Vary") != "" {
			t.Errorf("%s: %d, %v", path, res.StatusCode, res.Header)
		}
		for _, same := range []string{etag, "W/" + etag, `"x", ` + etag} {
			if res, size := ask(path, same); res.StatusCode != 304 || size != 0 || res.Header.Get("ETag") != etag || res.Header.Get("Cache-Control") == "" {
				t.Errorf("%s with %s: %d, %d bytes, %v", path, same, res.StatusCode, size, res.Header)
			}
		}
		if res, _ := ask(path, `"another"`); res.StatusCode != 200 {
			t.Errorf("%s with another tag: %d", path, res.StatusCode)
		}
	}
	fr, _ := ask("/v1/surahs?lang=fr", "")
	en, _ := ask("/v1/surahs?lang=en", "")
	if fr.Header.Get("ETag") == en.Header.Get("ETag") {
		t.Error("two languages with one tag")
	}
}

// snapshot is every row of the text with the transaction that wrote it.
func snapshot(t *testing.T, a *apptest.App) string {
	t.Helper()
	var all strings.Builder
	for _, table := range []string{"arabic_sources", "surahs", "surah_meanings", "ayahs", "sajdah_notes"} {
		var sum string
		if err := a.Pool.QueryRow(t.Context(), `SELECT md5(string_agg(x.xmin::TEXT || x::TEXT, '|' ORDER BY x::TEXT)) FROM `+table+` x`).Scan(&sum); err != nil {
			t.Fatal(err)
		}
		all.WriteString(sum)
	}
	return all.String()
}

func TestIngestAgainChangesNothing(t *testing.T) {
	a := startWithText(t)
	before := snapshot(t, a)
	done, err := content.Ingest(t.Context(), a.Pool)
	if err != nil || done != (content.Ingested{}) {
		t.Errorf("%+v, %v", done, err)
	}
	if snapshot(t, a) != before {
		t.Error("rows were written again")
	}
}

func TestIngestRefusesToChangeAnAyah(t *testing.T) {
	a := startWithText(t)
	behindTheTriggers(a, `UPDATE ayahs SET text = text || 'x' WHERE surah_id = 2 AND number = 255`)
	a.Exec(`DELETE FROM surah_meanings WHERE surah_id = 1`) // would be written again
	before := snapshot(t, a)
	if _, err := content.Ingest(t.Context(), a.Pool); err == nil || !strings.Contains(err.Error(), "refused, because what is stored differs") || !strings.Contains(err.Error(), "2:255") {
		t.Errorf("%v", err)
	}
	if snapshot(t, a) != before {
		t.Error("something was written all the same")
	}
}

// What is lost is put back; what is ours follows the files.
func TestIngestRepairs(t *testing.T) {
	a := startWithText(t)
	behindTheTriggers(a, `DELETE FROM ayahs WHERE surah_id = 2 AND number = 255`)
	a.Exec(`UPDATE surah_meanings SET meaning = 'x' WHERE surah_id = 2 AND language = 'en'`)
	a.Exec(`UPDATE surahs SET name = 'x' WHERE id = 2`)
	done, err := content.Ingest(t.Context(), a.Pool)
	if err != nil || done != (content.Ingested{Ayahs: 1, Names: 2}) {
		t.Errorf("%+v, %v", done, err)
	}
}

func TestTheDatabaseRefusesChanges(t *testing.T) {
	a := startWithText(t)
	for _, statement := range []string{
		`UPDATE ayahs SET juz = juz WHERE surah_id = 1`,
		`DELETE FROM ayahs WHERE surah_id = 114`,
		`TRUNCATE ayahs CASCADE`,
		`UPDATE surahs SET bismillah = bismillah WHERE id = 95`,
		`UPDATE surahs SET name_arabic = name WHERE id = 95`,
		`DELETE FROM surahs WHERE id = 114`,
		`TRUNCATE surahs CASCADE`,
	} {
		if _, err := a.Pool.Exec(t.Context(), statement); err == nil || !strings.Contains(err.Error(), "only added") {
			t.Errorf("%s: %v", statement, err)
		}
	}
	behind := `INSERT INTO surahs SELECT 9, name_arabic, name, revelation_place, revelation_order, ayah_count, 'x' FROM surahs WHERE id = 9`
	if _, err := a.Pool.Exec(t.Context(), behind); err == nil || !strings.Contains(err.Error(), "surahs_check") {
		t.Errorf("a Bismillah before 9: %v", err)
	}
}

// One wrong letter anywhere, and none of the text is served, until it is right again.
func TestAChangedTextIsNotServed(t *testing.T) {
	for name, change := range map[string]string{
		"one letter": `UPDATE ayahs SET text = overlay(text PLACING chr(ascii(text) + 1) FROM 1 FOR 1) WHERE surah_id = 2 AND number = 255`,
		"one letter, with a fitting fingerprint": `UPDATE ayahs SET (text, sha256) = (SELECT t, encode(sha256(convert_to(t, 'UTF8')), 'hex') FROM (SELECT text || 'x' AS t) y)
			WHERE surah_id = 2 AND number = 255`,
		"two exchanged": `UPDATE ayahs a SET text = b.text, sha256 = b.sha256 FROM ayahs b
			WHERE a.surah_id = 2 AND b.surah_id = 2 AND (a.number, b.number) IN ((3, 4), (4, 3))`,
		"one missing":                        `DELETE FROM ayahs WHERE surah_id = 114 AND number = 6`,
		"a mark lost in the Bismillah of 95": `UPDATE surahs SET bismillah = (SELECT bismillah FROM surahs WHERE id = 2) WHERE id = 95`,
		"another Juz":                        `UPDATE ayahs SET juz = 2 WHERE surah_id = 1 AND number = 1`,
	} {
		t.Run(name, func(t *testing.T) {
			a := startWithText(t)
			// The API checks before it is ready.
			check := func() { a.Process(fx.Invoke(content.CheckOnStart)) }
			check()
			get(t, a, 200, "/v1/surahs/1")

			behindTheTriggers(a, change)
			check()
			for _, path := range []string{"/v1/surahs", "/v1/surahs/1", "/v1/surahs/1/ayahs", "/v1/surahs/1/ayahs/1", "/v1/juz"} {
				b := a.Browser()
				b.Refused(503, "content_check_failed", "GET", path, nil)
				if b.Header.Get("Retry-After") == "" || b.Header.Get("Cache-Control") != "" {
					t.Errorf("%s: %v", path, b.Header)
				}
			}
			rows := func(action string) int {
				return a.Count(`SELECT COUNT(*) FROM audit_log WHERE actor_kind = 'system' AND action = $1`, action)
			}
			check() // finds the same again, and that is no news
			if rows("content.check_fail") != 1 {
				t.Errorf("%d rows in the audit log", rows("content.check_fail"))
			}

			behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs`)
			if _, err := content.Ingest(t.Context(), a.Pool); err != nil {
				t.Fatal(err)
			}
			a.Browser().Refused(503, "content_check_failed", "GET", "/v1/surahs/1", nil)
			check()
			get(t, a, 200, "/v1/surahs/1")
			if rows("content.check_pass") != 1 {
				t.Errorf("%d rows for the end of it", rows("content.check_pass"))
			}
		})
	}
}

// The daily job does the same check.
func TestTheDailyJobFindsAChange(t *testing.T) {
	a := startWithText(t)
	behindTheTriggers(a, `UPDATE ayahs SET text = text || 'x' WHERE surah_id = 2 AND number = 255`)
	a.Process(queue.Worker)
	eventually(t, "the job closes the text", func() bool {
		return a.Count(`SELECT COUNT(*) FROM arabic_sources WHERE refused_since IS NOT NULL AND '2:255' = ANY(findings)`) == 1
	})
	get(t, a, 503, "/v1/surahs/1")
}

func TestNothingIsServedBeforeTheIngest(t *testing.T) {
	a := apptest.Start(t)
	behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs, arabic_sources`)
	a.Process(fx.Invoke(content.CheckOnStart))
	a.Browser().Refused(503, "content_check_failed", "GET", "/v1/surahs", nil)
}
