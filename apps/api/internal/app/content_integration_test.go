//go:build integration

package app_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"os"
	"reflect"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/content"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// textOf is the module as a program of its own has it, for example `qp content:ingest`.
func textOf(a *apptest.App) *content.Service { return textLoggingTo(a, &logged{}) }

// startWithText is the API with a freshly ingested text.
func startWithText(t *testing.T, options ...fx.Option) *apptest.App {
	t.Helper()
	a := apptest.Start(t, options...)
	behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs, arabic_sources CASCADE`)
	done, err := textOf(a).Ingest(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if done != (content.Ingested{Surahs: 114, Ayahs: 6236, Words: 114 * 5, SajdahNotes: 15}) {
		t.Fatalf("%+v", done)
	}
	return a
}

// behindTheTriggers is somebody with full rights on the database, or a disk that fails. Foreign
// keys still hold. All in one statement: one that fails must not leave the triggers of the
// database, which all tests share, switched off for the rest of them.
func behindTheTriggers(a *apptest.App, statement string) {
	a.Exec(`DO $all$
		DECLARE
			guarded REGCLASS[] := ARRAY (SELECT DISTINCT tgrelid::REGCLASS FROM pg_trigger WHERE NOT tgisinternal);
			one REGCLASS;
		BEGIN
			FOREACH one IN ARRAY guarded LOOP EXECUTE format('ALTER TABLE %s DISABLE TRIGGER USER', one); END LOOP;
			EXECUTE $one$` + statement + `$one$;
			FOREACH one IN ARRAY guarded LOOP EXECUTE format('ALTER TABLE %s ENABLE TRIGGER USER', one); END LOOP;
		END $all$`)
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

// What callers get, put together again, is the pinned text in every code point. A mark that is
// lost anywhere between the table and the answer is found here.
func TestTheAnswersAreThePinnedText(t *testing.T) {
	a := startWithText(t)
	whole := sha256.New()
	bismillahs := 0
	for surah := 1; surah <= 114; surah++ {
		answer := get(t, a, 200, fmt.Sprintf("/v1/surahs/%d/ayahs", surah))
		front, has := answer["bismillah"].(string)
		if has {
			front += " "
			bismillahs++
		}
		for i, x := range items(t, answer) {
			if i > 0 {
				front = ""
			}
			_, _ = fmt.Fprintf(whole, "%d|%d|%s%s\n", surah, i+1, front, x["text"])
			if surah == 1 || surah == 9 || surah > 90 { // the other address of the same Ayahs
				one := get(t, a, 200, fmt.Sprintf("/v1/surahs/%d/ayahs/%d", surah, i+1))
				if !reflect.DeepEqual(one, x) {
					t.Errorf("%d:%d: %v, in the list %v", surah, i+1, one, x)
				}
			}
		}
	}
	// From ADR 0002, and not from the program.
	const pinned = "9cf746b2c7501b4497d5db95589b99feab1e641a04bf1856c55a74cba39ecbf3"
	if got := hex.EncodeToString(whole.Sum(nil)); got != pinned || bismillahs != 112 {
		t.Errorf("the answers have the checksum %s, with %d Bismillahs", got, bismillahs)
	}
}

// Tanzil's data file, read a second time and in another way than the ingest does.
func TestTheAnswersFitTanzilsData(t *testing.T) {
	a := startWithText(t)
	raw, err := os.ReadFile("../modules/content/data/quran-data.xml")
	if err != nil {
		t.Fatal(err)
	}
	attributes := func(tag string) []map[string]string {
		var out []map[string]string
		for _, m := range regexp.MustCompile(`<`+tag+` ([^>]*)/>`).FindAllStringSubmatch(string(raw), -1) {
			one := map[string]string{}
			for _, x := range regexp.MustCompile(`(\w+)="([^"]*)"`).FindAllStringSubmatch(m[1], -1) {
				one[x[1]] = x[2]
			}
			out = append(out, one)
		}
		return out
	}

	places := map[string]string{"Meccan": "makkah", "Medinan": "madinah"}
	surahs := items(t, get(t, a, 200, "/v1/surahs"))
	for i, want := range attributes("sura") {
		got := surahs[i]
		text := func(field string) string { return fmt.Sprint(got[field]) }
		if text("id") != want["index"] || text("name_arabic") != want["name"] || text("ayah_count") != want["ayas"] ||
			text("revelation_order") != want["order"] || text("revelation_place") != places[want["type"]] {
			t.Errorf("%v, want %v", got, want)
		}
		if first := get(t, a, 200, "/v1/surahs/"+want["index"]+"/ayahs/1"); fmt.Sprint(first["ordinal"].(float64)-1) != want["start"] {
			t.Errorf("Surah %s begins at %v, want after %s", want["index"], first["ordinal"], want["start"])
		}
		// Tanzil doubles long vowels. Without vowels the two spellings are the same.
		if want["tname"] = strings.Replace(want["tname"], "Al-Ghaafir", "Ghafir", 1); consonants(text("name")) != consonants(want["tname"]) {
			t.Errorf("Surah %s is called %s, and by Tanzil %s", want["index"], got["name"], want["tname"])
		}
	}

	begins := func(tag string) map[string]string {
		out := map[string]string{}
		for _, x := range attributes(tag) {
			out[x["sura"]+":"+x["aya"]] = x["index"]
		}
		return out
	}
	juz, quarters, sajdahs := begins("juz"), begins("quarter"), begins("sajda")
	inJuz, inQuarter := "", ""
	for i := range surahs {
		for _, x := range items(t, get(t, a, 200, fmt.Sprintf("/v1/surahs/%d/ayahs", i+1))) {
			at := fmt.Sprintf("%v:%v", x["surah"], x["number"])
			if n, ok := juz[at]; ok {
				inJuz = n
			}
			if n, ok := quarters[at]; ok {
				inQuarter = n
			}
			_, sajdah := sajdahs[at]
			quarter := x["hizb_quarter"].(float64)
			if fmt.Sprint(x["juz"]) != inJuz || fmt.Sprint(quarter) != inQuarter || x["hizb"] != math.Ceil(quarter/4) || (x["sajdah"] != nil) != sajdah {
				t.Errorf("%s: %v, want Juz %s, quarter %s, sajdah %v", at, x, inJuz, inQuarter, sajdah)
			}
		}
	}
	if len(sajdahs) != 15 || inJuz != "30" || inQuarter != "240" {
		t.Errorf("read %d sajdahs, up to Juz %s, quarter %s", len(sajdahs), inJuz, inQuarter)
	}
}

func consonants(name string) string {
	var out []rune
	for _, r := range strings.ToLower(name) {
		if strings.ContainsRune("bcdfgjklmnpqrstvxz", r) && (len(out) == 0 || out[len(out)-1] != r) {
			out = append(out, r)
		}
	}
	return string(out)
}

// The names and meanings as the file has them, whose checksum a test of the module holds.
func TestTheAnswersFitOurNames(t *testing.T) {
	a := startWithText(t)
	raw, err := os.ReadFile("../modules/content/names/surah-names.json")
	if err != nil {
		t.Fatal(err)
	}
	var file map[string]any
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	for _, lang := range []string{"en", "fr", "zh-Hans", "fa", "bn"} {
		for i, got := range items(t, get(t, a, 200, "/v1/surahs?lang="+lang)) {
			want := file["surahs"].([]any)[i].(map[string]any)
			if got["id"] != want["id"] || got["name"] != want["name"] || got["meaning"] != want["meanings"].(map[string]any)[lang] || got["meaning_reviewed"] != false {
				t.Errorf("%s: %v, want %v", lang, got, want)
			}
		}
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
	b.Refused(404, "surah_not_found", "GET", "/v1/surahs/115/ayahs/1", nil)
	b.Refused(404, "surah_not_found", "GET", "/v1/surahs/-1/ayahs/1", nil)
	// One thing has one address.
	for _, path := range []string{"/v1/surahs/01", "/v1/surahs/+1", "/v1/surahs/%31", "/v1/surahs/-0", "/v1/surahs/1x", "/v1/surahs/99999", "/v1/surahs/+1/ayahs", "/v1/surahs/1/ayahs/01"} {
		b.Refused(422, "validation_failed", "GET", path, nil)
	}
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
		if res.StatusCode != 200 || size == 0 || etag == "" || res.Header.Get("Cache-Control") != "public, max-age=3600" ||
			res.Header.Get("Access-Control-Allow-Origin") != "*" || res.Header.Get("Vary") != "" {
			t.Errorf("%s: %d, %v", path, res.StatusCode, res.Header)
		}
		for _, same := range []string{etag, "W/" + etag, `"x", ` + etag} {
			if res, size := ask(path, same); res.StatusCode != 304 || size != 0 || res.Header.Get("ETag") != etag || res.Header.Get("Cache-Control") == "" {
				t.Errorf("%s with %s: %d, %d bytes, %v", path, same, res.StatusCode, size, res.Header)
			}
		}
		head, err := http.Head(a.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		_ = head.Body.Close()
		if head.StatusCode != 200 || head.Header.Get("ETag") != etag || head.Header.Get("Cache-Control") != res.Header.Get("Cache-Control") {
			t.Errorf("HEAD %s: %d, %v", path, head.StatusCode, head.Header)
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

// snapshot is every row of the text with the transaction that wrote it. The row of the source
// is left out: each check writes its time there.
func snapshot(t *testing.T, a *apptest.App) string {
	t.Helper()
	var all strings.Builder
	for _, table := range []string{"surahs", "surah_meanings", "ayahs", "sajdah_notes"} {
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
	done, err := textOf(a).Ingest(t.Context())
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
	if _, err := textOf(a).Ingest(t.Context()); err == nil || !strings.Contains(err.Error(), "refused, because what is stored differs") || !strings.Contains(err.Error(), "2:255") {
		t.Errorf("%v", err)
	}
	if snapshot(t, a) != before {
		t.Error("something was written all the same")
	}
}

// What is lost is put back, what is ours follows the files, and what does not belong there
// goes, so that the next check finds nothing.
func TestIngestRepairs(t *testing.T) {
	a := startWithText(t)
	behindTheTriggers(a, `DELETE FROM ayahs WHERE surah_id = 2 AND number = 255`)
	a.Exec(`UPDATE surah_meanings SET meaning = 'x' WHERE surah_id = 2 AND language = 'en'`)
	a.Exec(`INSERT INTO surah_meanings VALUES (2, 'xx', 'x', TRUE)`)
	a.Exec(`UPDATE surahs SET name = 'x' WHERE id = 2`)
	a.Exec(`INSERT INTO sajdah_notes VALUES (2, 1, '{}', TRUE)`)
	a.Exec(`UPDATE sajdah_notes SET not_counted_by = '{hanafi}' WHERE surah_id = 32`)
	a.Exec(`DELETE FROM sajdah_notes WHERE surah_id = 19`)
	if err := textOf(a).Check(t.Context()); err != nil {
		t.Fatal(err)
	}
	get(t, a, 503, "/v1/surahs/1")
	done, err := textOf(a).Ingest(t.Context())
	if err != nil || done != (content.Ingested{Ayahs: 1, Words: 3, SajdahNotes: 3}) {
		t.Errorf("%+v, %v", done, err)
	}
	get(t, a, 200, "/v1/surahs/1") // the ingest has checked, so nobody has to wait for the next day
}

func TestSeveralIngestsAtOnce(t *testing.T) {
	a := apptest.Start(t)
	behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs, arabic_sources CASCADE`)
	var ayahs atomic.Int64
	var wg sync.WaitGroup
	for range 5 {
		wg.Go(func() {
			done, err := textOf(a).Ingest(t.Context())
			if err != nil {
				t.Error(err)
			}
			ayahs.Add(done.Ayahs)
		})
	}
	wg.Wait()
	if ayahs.Load() != 6236 {
		t.Errorf("%d Ayahs were written", ayahs.Load())
	}
	get(t, a, 200, "/v1/surahs/1")
}

func TestTheDatabaseRefusesChanges(t *testing.T) {
	a := startWithText(t)
	statements := []string{
		`DELETE FROM ayahs WHERE surah_id = 114`, `TRUNCATE ayahs CASCADE`,
		`DELETE FROM surahs WHERE id = 114`, `TRUNCATE surahs CASCADE`,
	}
	for _, c := range a.Rows(`SELECT table_name, column_name FROM information_schema.columns
		WHERE table_schema = 'public' AND table_name IN ('ayahs', 'surahs') AND NOT (table_name = 'surahs' AND column_name = 'name')`) {
		statements = append(statements, fmt.Sprintf(`UPDATE %s SET %s = %s`, c[0], c[1], c[1]))
	}
	if len(statements) != 4+8+6 {
		t.Fatalf("%d statements", len(statements))
	}
	for _, statement := range statements {
		if _, err := a.Pool.Exec(t.Context(), statement); err == nil || !strings.Contains(err.Error(), "only added") {
			t.Errorf("%s: %v", statement, err)
		}
	}
	behind := `INSERT INTO surahs SELECT 9, name_arabic, name, revelation_place, revelation_order, ayah_count, 'x' FROM surahs WHERE id = 9`
	if _, err := a.Pool.Exec(t.Context(), behind); err == nil || !strings.Contains(err.Error(), "surahs_check") {
		t.Errorf("a Bismillah before 9: %v", err)
	}
}

// watching is the check that the API makes when it starts.
var watching = fx.Invoke(content.KeepWatch)

// system counts what the program itself wrote into the audit log.
func system(a *apptest.App, action string) int {
	return a.Count(`SELECT COUNT(*) FROM audit_log WHERE actor_kind = 'system' AND action = $1`, action)
}

var allPaths = []string{"/v1/surahs", "/v1/surahs/1", "/v1/surahs/1/ayahs", "/v1/surahs/1/ayahs/1", "/v1/juz"}

func closed(t *testing.T, a *apptest.App) {
	t.Helper()
	for _, path := range allPaths {
		b := a.Browser()
		b.Refused(503, "content_check_failed", "GET", path, nil)
		if b.Header.Get("Retry-After") == "" || b.Header.Get("Cache-Control") != "" {
			t.Errorf("%s: %v", path, b.Header)
		}
	}
}

// Anything wrong anywhere in the tables, and none of the text is served, until it is right again.
func TestAChangedTextIsNotServed(t *testing.T) {
	a := startWithText(t)
	notice := a.Rows(`SELECT notice FROM arabic_sources`)[0][0]
	for name, change := range map[string]string{
		"one letter": `UPDATE ayahs SET text = overlay(text PLACING chr(ascii(text) + 1) FROM 1 FOR 1) WHERE surah_id = 2 AND number = 255`,
		"one letter, with a fitting fingerprint": `UPDATE ayahs SET (text, sha256) = (SELECT t, encode(sha256(convert_to(t, 'UTF8')), 'hex') FROM (SELECT text || 'x' AS t) y)
			WHERE surah_id = 2 AND number = 255`,
		"two exchanged": `UPDATE ayahs a SET text = b.text, sha256 = b.sha256 FROM ayahs b
			WHERE a.surah_id = 2 AND b.surah_id = 2 AND (a.number, b.number) IN ((3, 4), (4, 3))`,
		"one missing":                        `DELETE FROM ayahs WHERE surah_id = 114 AND number = 6`,
		"a mark lost in the Bismillah of 95": `UPDATE surahs SET bismillah = (SELECT bismillah FROM surahs WHERE id = 2) WHERE id = 95`,
		"another Juz":                        `UPDATE ayahs SET juz = 2 WHERE surah_id = 1 AND number = 1`,
		"another Arabic name":                `UPDATE surahs SET name_arabic = name WHERE id = 114`,
		"another place":                      `UPDATE surahs SET revelation_place = 'madinah' WHERE id = 114`,
		"a sajdah missing":                   `DELETE FROM sajdah_notes WHERE surah_id = 32`,
		"a sajdah too many":                  `INSERT INTO sajdah_notes VALUES (2, 255, '{}', TRUE)`,
		"another school":                     `UPDATE sajdah_notes SET not_counted_by = '{hanafi,maliki,shafii,hanbali}' WHERE surah_id = 32`,
		"a note called reviewed":             `UPDATE sajdah_notes SET reviewed = TRUE WHERE surah_id = 32`,
		"another meaning":                    `UPDATE surah_meanings SET meaning = 'x' WHERE surah_id = 91 AND language = 'zh-Hans'`,
		"another notice":                     `UPDATE arabic_sources SET notice = 'free for all'`,
	} {
		t.Run(name, func(t *testing.T) {
			get(t, a, 200, "/v1/surahs/1")
			fails, passes := system(a, "content.check_fail"), system(a, "content.check_pass")
			behindTheTriggers(a, change)
			a.Process(watching)() // finds it, and ends
			closed(t, a)
			a.Process(watching)() // finds the same again, and that is no news
			if n := system(a, "content.check_fail") - fails; n != 1 {
				t.Errorf("%d rows in the audit log", n)
			}

			behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs CASCADE`)
			if name == "another notice" {
				a.Exec(`UPDATE arabic_sources SET notice = $1`, notice)
			}
			if _, err := textOf(a).Ingest(t.Context()); err != nil {
				t.Fatal(err)
			}
			get(t, a, 200, "/v1/surahs/1")
			if n := system(a, "content.check_pass") - passes; n != 1 {
				t.Errorf("%d rows for the end of it", n)
			}
		})
	}
}

// Between two checks the answer itself is compared: whoever would get something wrong gets
// nothing, and from then on nobody does.
func TestAWrongAnswerIsHeldBack(t *testing.T) {
	a := startWithText(t)
	for name, tc := range map[string]struct {
		change string
		paths  []string
	}{
		"a mark lost": {`UPDATE ayahs SET text = left(text, -1) WHERE surah_id = 2 AND number = 255`, []string{"/v1/surahs/2/ayahs", "/v1/surahs/2/ayahs/255"}},
		"one missing": {`DELETE FROM ayahs WHERE surah_id = 2 AND number = 286`, []string{"/v1/surahs/2/ayahs", "/v1/surahs/2/ayahs/286"}},
		"the Bismillah of 95": {`UPDATE surahs SET bismillah = (SELECT bismillah FROM surahs WHERE id = 2) WHERE id = 95`,
			[]string{"/v1/surahs", "/v1/surahs/95", "/v1/surahs/95/ayahs"}},
		"an Arabic name":  {`UPDATE surahs SET name_arabic = name WHERE id = 2`, []string{"/v1/surahs", "/v1/surahs/2"}},
		"a Surah missing": {"", []string{"/v1/surahs", "/v1/surahs/114"}},
		"a sajdah":        {`DELETE FROM sajdah_notes WHERE surah_id = 32`, []string{"/v1/surahs/32/ayahs/15"}},
	} {
		for _, path := range tc.paths {
			t.Run(name+" "+path, func(t *testing.T) {
				before := system(a, "content.check_fail")
				if name == "a Surah missing" { // its rows hang on each other
					a.Exec(`DELETE FROM surah_meanings WHERE surah_id = 114`)
					behindTheTriggers(a, `DELETE FROM ayahs WHERE surah_id = 114`)
					behindTheTriggers(a, `DELETE FROM surahs WHERE id = 114`)
				} else {
					behindTheTriggers(a, tc.change)
				}
				get(t, a, 200, "/v1/surahs/3/ayahs/1") // right, so it goes out
				a.Browser().Refused(503, "content_check_failed", "GET", path, nil)
				closed(t, a)
				if n := system(a, "content.check_fail") - before; n != 1 {
					t.Errorf("%d rows in the audit log", n)
				}
				behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs CASCADE`)
				if _, err := textOf(a).Ingest(t.Context()); err != nil {
					t.Fatal(err)
				}
				get(t, a, 200, path)
			})
		}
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
	closed(t, a)
}

// A daily check that cannot run counts as failed. River tries it again, and then it opens.
func TestTheDailyJobThatCannotCheck(t *testing.T) {
	a := startWithText(t)
	a.Exec(`ALTER TABLE ayahs RENAME TO ayahs_away`)
	back := sync.OnceFunc(func() { a.Exec(`ALTER TABLE ayahs_away RENAME TO ayahs`) })
	defer back()
	var log logged
	a.Process(queue.Worker, log.option())
	eventually(t, "the job has failed", func() bool {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'content_check' AND (state = 'retryable' OR attempt > 1)`) == 1
	})
	closed(t, a)
	if system(a, "content.check_fail") != 1 || !log.has("ERROR", "job failed") || !log.has("ERROR", "could not be checked") {
		t.Errorf("%d rows, log: %s", system(a, "content.check_fail"), log.String())
	}
	back()
	eventually(t, "the next try opens it", func() bool { return system(a, "content.check_pass") == 1 })
	get(t, a, 200, "/v1/surahs/1")
}

// The API starts whatever is wrong with the text, serves all but the text, and opens that as
// soon as it can check.
func TestTheAPIStartsWithoutACheck(t *testing.T) {
	startWithText(t)
	for name, tc := range map[string]struct {
		hinder func(*testing.T, *apptest.App) (end func())
	}{
		"a table cannot be read": {func(_ *testing.T, a *apptest.App) func() {
			a.Exec(`ALTER TABLE ayahs RENAME TO ayahs_away`)
			return func() { a.Exec(`ALTER TABLE ayahs_away RENAME TO ayahs`) }
		}},
		"somebody holds the lock": {func(t *testing.T, a *apptest.App) func() {
			tx, err := a.Pool.Begin(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(t.Context(), `SELECT * FROM arabic_sources FOR UPDATE`); err != nil {
				t.Fatal(err)
			}
			return func() { _ = tx.Rollback(context.Background()) }
		}},
	} {
		t.Run(name, func(t *testing.T) {
			end := sync.OnceFunc(tc.hinder(t, apptest.Start(t)))
			defer end()
			began := time.Now()
			a := apptest.Start(t)
			if took := time.Since(began); took > 12*time.Second {
				t.Errorf("the start took %s", took)
			}
			closed(t, a)
			a.SignUp("amina@b.test", password)
			end()
			eventually(t, "the text opens by itself", func() bool {
				status, _ := a.Browser().Do("GET", "/v1/surahs/1", nil)
				return status == 200
			})
		})
	}
}

// The API that starts on a changed text knows it before the first answer.
func TestTheAPIChecksWhenItStarts(t *testing.T) {
	good := startWithText(t)
	tx, err := good.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(t.Context(), `SELECT * FROM arabic_sources FOR UPDATE`); err != nil {
		t.Fatal(err)
	}
	go func() { // the check takes a while, and the API waits for it
		for range 100 {
			var waiting bool
			err := good.Pool.QueryRow(context.Background(), `SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock')`).Scan(&waiting)
			if err != nil || waiting {
				break
			}
			time.Sleep(50 * time.Millisecond)
		}
		time.Sleep(time.Second)
		_ = tx.Rollback(context.Background())
	}()
	get(t, apptest.Start(t), 200, "/v1/surahs/2/ayahs/255")
	behindTheTriggers(good, `UPDATE ayahs SET text = text || 'x' WHERE surah_id = 2 AND number = 255`)
	a := apptest.Start(t)
	if n := a.Count(`SELECT COUNT(*) FROM arabic_sources WHERE refused_since IS NOT NULL AND findings::text LIKE '%2:255%'`); n != 1 {
		t.Error("nothing was found before the first answer")
	}
	closed(t, a)
}

// The limits of the API at its start do not help the daily job, which has minutes.
func TestTheCheckDoesNotWaitForALock(t *testing.T) {
	a := startWithText(t)
	tx, err := a.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(t.Context(), `SELECT * FROM arabic_sources FOR UPDATE`); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	began := time.Now()
	if err := textOf(a).Check(ctx); err == nil {
		t.Error("a check without the lock passed")
	}
	if took := time.Since(began); took > 12*time.Second {
		t.Errorf("it waited %s", took)
	}
}

// Without a worker nothing is checked, and nothing fails either. The API notices it.
func TestNoCheckForTooLong(t *testing.T) {
	a := startWithText(t)
	overdue := func() (int, *logged) {
		var log logged
		if err := textLoggingTo(a, &log).ReportOverdue(t.Context()); err != nil {
			t.Fatal(err)
		}
		return system(a, "content.check_overdue"), &log
	}
	a.Exec(`UPDATE arabic_sources SET checked_at = NOW() - INTERVAL '35 hours', ingested_at = NOW() - INTERVAL '90 days'`)
	if n, log := overdue(); n != 0 || log.String() != "" {
		t.Errorf("after 35 hours: %d, %s", n, log)
	}
	a.Exec(`UPDATE arabic_sources SET checked_at = NOW() - INTERVAL '37 hours'`)
	for range 2 { // the log each time, the staff once
		if n, log := overdue(); n != 1 || !log.has("ERROR", "36 hours") {
			t.Errorf("after 37 hours: %d, %s", n, log)
		}
	}
	get(t, a, 200, "/v1/surahs/1") // each answer is still compared
	if err := textOf(a).Check(t.Context()); err != nil {
		t.Fatal(err)
	}
	a.Exec(`UPDATE arabic_sources SET checked_at = NOW() - INTERVAL '37 hours'`)
	if n, _ := overdue(); n != 2 {
		t.Errorf("the second time: %d", n)
	}

	// The API looks by itself.
	a.Exec(`UPDATE arabic_sources SET checked_at = NOW() - INTERVAL '37 hours', overdue_since = NULL`)
	a.Exec(`ALTER TABLE ayahs RENAME TO ayahs_away`) // or its own check would do
	defer a.Exec(`ALTER TABLE ayahs_away RENAME TO ayahs`)
	a.Process(watching)
	eventually(t, "the API reports it", func() bool { return system(a, "content.check_overdue") == 3 })
}

func TestNothingIsServedBeforeTheIngest(t *testing.T) {
	a := apptest.Start(t)
	behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs, arabic_sources CASCADE`)
	closed(t, a)
	closed(t, apptest.Start(t))
}

// Tables that nobody has checked yet are not trusted.
func TestNothingIsServedBeforeTheFirstCheck(t *testing.T) {
	a := startWithText(t)
	a.Exec(`UPDATE arabic_sources SET checked_at = NULL`)
	closed(t, a)
}

// logged is a log that a test can read.
type logged struct {
	mu sync.Mutex
	b  strings.Builder
}

func (l *logged) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *logged) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

func (l *logged) has(level, message string) bool {
	for line := range strings.Lines(l.String()) {
		if strings.Contains(line, "level="+level) && strings.Contains(line, message) {
			return true
		}
	}
	return false
}

func (l *logged) logger() *slog.Logger { return slog.New(slog.NewTextHandler(l, nil)) }

func (l *logged) option() fx.Option {
	return fx.Decorate(func(*slog.Logger) *slog.Logger { return l.logger() })
}

func textLoggingTo(a *apptest.App, l *logged) *content.Service {
	q := sqlcdb.New(a.Pool)
	return content.NewService(q, a.Pool, audit.NewService(q), l.logger())
}
