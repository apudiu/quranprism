//go:build integration

package app_test

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts/textstest"
	"github.com/apudiu/quranprism/api/internal/platform/media/mediatest"
)

var recitationPermissions = []string{"reciter:view", "reciter:create", "reciter:update", "reciter:disable", "reciter:publish", "audio_file:view", "audio_file:upload"}

// studio is staff who may do everything with recitations, a Source that is approved, and an
// Edition of it without a text.
type studio struct {
	*apptest.Browser
	t               *testing.T
	a               *apptest.App
	source, edition string
}

func atStudio(t *testing.T, options ...fx.Option) studio {
	t.Helper()
	a, b, s, e := withEdition(t, options...)
	a.Grant(admin, "Recitation", recitationPermissions...)
	return studio{b, t, a, s, e}
}

// recited is a text for these tests. In it 112:3 and 112:4 are one passage, and 108:2 has only
// added words.
func recited() []textstest.Ayah {
	rows := textstest.Whole(1)
	textstest.Set(rows, 112, 3, func(r *textstest.Ayah) { r.Text, r.Notes = "Lomi dera safu nite kola beru.", "" })
	textstest.Set(rows, 112, 4, func(r *textstest.Ayah) { r.Text, r.Notes = "Lomi dera safu nite kola beru.", "" })
	textstest.Set(rows, 108, 2, func(r *textstest.Ayah) { r.Text, r.Notes = "[Balo doru vani]", "" })
	return rows
}

func (s studio) text(version, released string, rows []textstest.Ayah) string {
	s.t.Helper()
	id := imported(s.Browser, s.edition, textstest.CSV("invented", version, released, rows))
	waitFor(s.Browser, id, "checking")
	for _, f := range findings(s.Browser, id, "") {
		say := fields{"answer": "accept"}
		switch f["kind"] {
		case "identity", "version":
		case "joined":
			say = fields{"answer": "joined", "passages": []any{fields{"ayah_from": f["ayah_from"], "ayah_to": f["ayah_to"], "text_of": f["ayah_to"]}}}
		default:
			s.Fatal("a finding that was not expected:", f)
		}
		answer(s.Browser, 200, f, say)
	}
	change(s.Browser, 200, id, "complete", nil)
	waitFor(s.Browser, id, "draft")
	return id
}

func (s studio) reciter(slug string, change fields) string {
	s.t.Helper()
	return s.Send(201, "POST", "/v1/admin/reciters", with(fields{
		"slug": slug, "name": "Voice of " + slug, "language_id": idOfLanguage(s.Browser, "fr"), "source_id": s.source, "edition_id": s.edition,
		"kind": "hosted", "commissioned": false, "reads_added": false, "reads_notes": false, "reads_bismillah": true,
	}, change))["id"].(string)
}

var ofArabic = fields{"edition_id": nil, "reads_added": nil, "reads_notes": nil, "reads_bismillah": nil, "style": "murattal", "riwayah": "hafs", "read_by_a_man": true}

func (s studio) arabic(slug string, change fields) string {
	s.t.Helper()
	return s.reciter(slug, with(with(ofArabic, fields{"language_id": idOfLanguage(s.Browser, "ar")}), change))
}

var tones sync.Map

var untagged = []string{"-id3v2_version", "0", "-write_id3v1", "0"}

// tone is one second of sound. Another number is another file.
func tone(t *testing.T, n int) []byte {
	t.Helper()
	if b, ok := tones.Load(n); ok {
		return b.([]byte)
	}
	b := mediatest.Tone{MS: 1000, Hz: 200 + n, Args: untagged}.Bytes(t)
	tones.Store(n, b)
	return b
}

func shaOf(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// stated is a text that the publisher says was read.
func stated(version string) url.Values {
	return url.Values{"read_from": {version}, "evidence": {"publisher_statement"}, "evidence_note": {"Their letter of May."}}
}

// audioAt is where a file for these Ayahs goes.
func audioAt(reciter string, surah, from, to int, read url.Values) string {
	return fmt.Sprintf("/v1/admin/reciters/%s/audio?surah=%d&ayah_from=%d&ayah_to=%d&%s", reciter, surah, from, to, read.Encode())
}

func zipAt(reciter string, surah int, read url.Values) string {
	return fmt.Sprintf("/v1/admin/reciters/%s/audio-zip?surah=%d&%s", reciter, surah, read.Encode())
}

func (s studio) uploads(batch string) []fields {
	s.t.Helper()
	return listOf(s.Browser, "/v1/admin/audio-uploads?limit=100&batch_id="+batch)
}

// ended waits until all files of a batch are in this state.
func (s studio) ended(batch, state string) []fields {
	s.t.Helper()
	var rows []fields
	eventually(s.t, "the uploads of "+batch+" are "+state, func() bool {
		rows = s.uploads(batch)
		return len(rows) > 0 && !slices.ContainsFunc(rows, func(u fields) bool { return u["state"] != state })
	})
	return rows
}

// takes one file and waits for it.
func (s studio) takes(reciter string, surah, from, to int, read url.Values, file []byte) fields {
	s.t.Helper()
	batch := s.Upload(202, audioAt(reciter, surah, from, to, read), file)
	if batch["files"] != 1.0 {
		s.t.Errorf("%v", batch)
	}
	return s.ended(batch["batch_id"].(string), "accepted")[0]
}

func (s studio) refuses(status int, code, path string, file []byte) fields {
	s.t.Helper()
	p := s.Upload(status, path, file)
	if p["code"] != code {
		s.t.Errorf("%s: %v, want the code %q", path, p, code)
	}
	return p
}

func (s studio) surah(reciter string, surah int, version string) fields {
	s.t.Helper()
	at := fmt.Sprintf("/v1/admin/reciters/%s/surahs/%d", reciter, surah)
	if version != "" {
		at += "?text_version_id=" + version
	}
	return s.Send(200, "GET", at, nil)
}

// places are the passages of a Surah with the files that are there: "1-2:<sha>".
func places(surah fields) (out []string) {
	for _, p := range surah["passages"].([]any) {
		p := p.(fields)
		sha := "-"
		if f, ok := p["file"].(fields); ok {
			sha = f["sha256"].(string)[:8]
		}
		out = append(out, fmt.Sprintf("%v-%v:%s", p["ayah_from"], p["ayah_to"], sha))
	}
	return out
}

func place(from, to int, file []byte) string {
	if file == nil {
		return fmt.Sprintf("%d-%d:-", from, to)
	}
	return fmt.Sprintf("%d-%d:%s", from, to, shaOf(file)[:8])
}

// zipped packs files under the names given, in their order.
func zipped(t *testing.T, names []string, files ...[]byte) []byte {
	t.Helper()
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for i, name := range names {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write(files[i]); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// meanwhile sends a request that has begun when somebody else changes a row, and can only go
// on once that is done.
func (s studio) meanwhile(change string, id any, send func(b *apptest.Browser) (int, fields)) (int, fields) {
	s.t.Helper()
	tx, err := s.a.Pool.Begin(s.t.Context())
	if err != nil {
		s.t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(s.t.Context())) }()
	if _, err := tx.Exec(s.t.Context(), change, id); err != nil {
		s.t.Fatal(err)
	}
	type answer struct {
		status int
		body   fields
	}
	came := make(chan answer, 1)
	go func() {
		one := s.a.Browser()
		one.ActAs(s.Browser)
		status, body := send(one)
		came <- answer{status, body}
	}()
	eventually(s.t, "it waits for the row", func() bool { return s.a.Count(`SELECT COUNT(*) FROM pg_locks WHERE NOT granted`) > 0 })
	if err := tx.Commit(s.t.Context()); err != nil {
		s.t.Fatal(err)
	}
	a := <-came
	return a.status, a.body
}

// fails is a statement that the database has to refuse, whoever sends it.
func (s studio) fails(why, sql string, args ...any) {
	s.t.Helper()
	if tag, err := s.a.Pool.Exec(s.t.Context(), sql, args...); err == nil {
		s.t.Errorf("possible: %s (%s)", why, tag)
	}
}

// From one file to a whole Surah that somebody listened to, in Arabic and in a translation.
func TestARecitationFromItsFilesToTheListening(t *testing.T) {
	s := atStudio(t)
	v1 := s.text("1.0.0", "2020-01-10", recited())
	fr, ar := s.reciter("a-voice", nil), s.arabic("a-reciter", nil)
	read := stated(v1)

	// Nothing is there yet, and all 114 say so.
	all := s.Send(200, "GET", "/v1/admin/reciters/"+fr+"/surahs", nil)
	items := all["items"].([]any)
	if len(items) != 114 || all["text_version_id"] != v1 {
		t.Fatalf("%v", all)
	}
	for n, want := range map[int]string{
		1:   "map[bismillah:none is_listened:false measuring:0 missing:[map[from:1 to:7]] other_text:0 passages:7 present:0 refused:0 surah:1]",
		112: "map[bismillah:missing is_listened:false measuring:0 missing:[map[from:1 to:4]] other_text:0 passages:3 present:0 refused:0 surah:112]",
		9:   "map[bismillah:none is_listened:false measuring:0 missing:[map[from:1 to:129]] other_text:0 passages:129 present:0 refused:0 surah:9]",
	} {
		if got := fmt.Sprint(items[n-1]); got != want {
			t.Errorf("got  %s\nwant %s", got, want)
		}
	}
	if got := places(s.surah(fr, 112, "")); !slices.Equal(got, []string{"0-0:-", "1-1:-", "2-2:-", "3-4:-"}) {
		t.Errorf("%v", got)
	}

	// One file: it is what was uploaded, byte for byte, with what a machine can say of it.
	first := tone(t, 1)
	up := s.takes(fr, 112, 1, 1, read, first)
	if up["sha256"] != shaOf(first) || up["read_from"] != v1 || up["evidence"] != "publisher_statement" || up["evidence_note"] != "Their letter of May." ||
		up["created_by_name"] != "Amina" || up["problem_code"] != "" || up["finished_at"] == nil {
		t.Errorf("%v", up)
	}
	one := s.surah(fr, 112, "")
	if got, want := places(one), []string{place(0, 0, nil), place(1, 1, first), place(2, 2, nil), place(3, 4, nil)}; !slices.Equal(got, want) {
		t.Errorf("%v, want %v", got, want)
	}
	if one["files_sha256"] != nil {
		t.Error("a Surah with holes counts as whole")
	}
	f := one["passages"].([]any)[1].(fields)["file"].(fields)
	if d := f["duration_ms"].(float64); d < 950 || d > 1100 || f["bit_rate"].(float64) < 120_000 || f["channels"] != 1.0 || f["sample_rate"] != 44100.0 ||
		f["loudness_lufs"].(float64) > -15 || f["loudness_lufs"].(float64) < -25 || f["is_current"] != true || f["kind"] != "hosted" || f["read_from"] != v1 || f["bytes"] != float64(len(first)) {
		t.Errorf("%v", f)
	}
	address := s.Send(200, "GET", "/v1/admin/audio-files/"+f["id"].(string)+"/address", nil)
	if !bytes.Equal(bytesAt(t, address["url"]), first) {
		t.Error("another file comes out than went in")
	}
	if until, err := time.Parse(time.RFC3339, address["expires_at"].(string)); err != nil || time.Until(until) > 15*time.Minute || time.Until(until) < 10*time.Minute {
		t.Errorf("%v %v", address["expires_at"], err)
	}
	res, err := http.Get(strings.Split(address["url"].(string), "?")[0]) //nolint:gosec,noctx // our own store
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if res.StatusCode != http.StatusForbidden {
		t.Errorf("without its signature: %s", res.Status)
	}
	s.Refused(404, "no_cover", "GET", "/v1/admin/audio-files/"+f["id"].(string)+"/cover", nil)

	// The rest, and then the ear of somebody else.
	third := tone(t, 3)
	s.takes(fr, 112, 2, 2, read, tone(t, 2))
	checks := "/v1/admin/reciters/" + fr + "/listening-checks"
	heard := fields{"surah": 112, "text_version_id": v1, "files_sha256": strings.Repeat("0", 64), "listened_by": "Yusuf Example", "is_not_the_narrator": true, "listened_to_all": true}
	s.Refused(409, "surah_not_whole", "POST", checks, heard)
	s.takes(fr, 112, 3, 4, read, third)
	files := s.surah(fr, 112, "")["files_sha256"]
	if files == nil {
		t.Fatal("the Surah is whole and has no fingerprint: only the Bismillah is missing")
	}
	s.Refused(409, "files_changed", "POST", checks, heard)
	heard["files_sha256"] = files
	for _, bad := range []fields{{"is_not_the_narrator": false}, {"listened_to_all": false}, {"listened_by": " "}, {"files_sha256": "x"}, {"surah": 115}} {
		s.Refused(422, "validation_failed", "POST", checks, with(heard, bad))
	}
	s.fails("published, without a voice that is human", `UPDATE reciters SET state = 'published', reading_fixed_at = NOW() WHERE id = $1`, fr)
	doc := s.Upload(201, "/v1/admin/sources/"+s.source+"/permission-documents", letter)["document"]
	confirm := func(by string) fields {
		t.Helper()
		return s.Send(201, "POST", "/v1/admin/reciters/"+fr+"/voice-confirmations", fields{"confirmed_by": by, "confirmed_on": inDays(-3), "document": doc, "document_name": "Letter.pdf"})
	}
	letterOf := confirm("Head Example")["id"].(string)
	for _, name := range []string{" voice of  A-VOICE", "Voice of a-voice.", "Voice\u200b of a\u2011voice", "head example", "H.e.a.d Example"} {
		s.Refused(422, "listened_by_narrator", "POST", checks, with(heard, fields{"listened_by": name}))
	}
	s.Refused(409, "surah_not_whole", "POST", checks, with(heard, fields{"text_version_id": nil}))
	check := s.Send(201, "POST", checks, heard)
	if check["holds"] != true || check["listened_by"] != "Yusuf Example" || check["created_by_name"] != "Amina" || check["ended_at"] != nil {
		t.Errorf("%v", check)
	}
	listened := func() any {
		return s.Send(200, "GET", "/v1/admin/reciters/"+fr+"/surahs", nil)["items"].([]any)[111].(fields)["is_listened"]
	}
	if listened() != true {
		t.Error("it was listened to, and the overview does not say so")
	}

	// Another file ends the check, also one for the Bismillah. The old file stays.
	s.takes(fr, 112, 0, 0, read, tone(t, 4))
	hold := func() (out []any) {
		for _, c := range listOf(s.Browser, checks+"?surah=112") {
			out = append(out, c["holds"], c["ended_at"] != nil, c["withdrawn_at"] != nil)
		}
		return out
	}
	if got := hold(); !slices.Equal(got, []any{false, true, false}) || listened() != false {
		t.Errorf("a check outlives another file: %v", got)
	}
	heard["files_sha256"] = s.surah(fr, 112, "")["files_sha256"]
	second := s.Send(201, "POST", checks, heard)["id"].(string)
	s.takes(fr, 112, 2, 2, read, tone(t, 2)) // the very same file once more changes nothing
	if got := hold(); !slices.Equal(got, []any{true, false, false, false, true, false}) {
		t.Errorf("the same file ended a check: %v", got)
	}
	s.takes(fr, 112, 3, 4, read, tone(t, 5))
	if got := hold(); !slices.Equal(got, []any{false, true, false, false, true, false}) {
		t.Errorf("a check outlives its file: %v", got)
	}
	heard["files_sha256"] = s.surah(fr, 112, "")["files_sha256"]
	last := s.Send(201, "POST", checks, heard)["id"].(string)
	s.Refused(422, "validation_failed", "POST", "/v1/admin/listening-checks/"+last+"/withdraw", fields{"reason": " "})
	if c := s.Send(200, "POST", "/v1/admin/listening-checks/"+last+"/withdraw", fields{"reason": "A word is missing in 112:2."}); c["holds"] != false || c["withdrawn_by_name"] != "Amina" {
		t.Errorf("%v", c)
	}
	s.Refused(409, "already_withdrawn", "POST", "/v1/admin/listening-checks/"+last+"/withdraw", fields{"reason": "r"})
	// Who listened turns out to be the narrator, by the name of the Reciter or by who signed. A
	// letter that was withdrawn says nothing any more.
	s.Send(200, "POST", "/v1/admin/voice-confirmations/"+letterOf+"/withdraw", fields{"reason": "r"})
	listens := func(name string) {
		t.Helper()
		s.Send(201, "POST", checks, with(heard, fields{"listened_by": name}))
	}
	holding := func() int { return s.a.Count(`SELECT COUNT(*) FROM listening_check_list WHERE holds`) }
	listens("Head Example")
	listens("Maryam Example")
	s.Send(200, "PATCH", "/v1/admin/reciters/"+fr, fields{"name": "Maryam Example."})
	if holding() != 1 {
		t.Errorf("%d checks hold after the Reciter got the name of one who listened", holding())
	}
	confirm("Somebody Else")
	if holding() != 1 {
		t.Errorf("%d checks hold after somebody else signed", holding())
	}
	confirm("HEAD EXAMPLE")
	if holding() != 0 {
		t.Errorf("%d checks hold of one who signed for the voice", holding())
	}

	// Whatever the rows say, a check only holds for the files that are there.
	withoutTriggers(t, s.a, `UPDATE listening_checks SET ended_at = NULL WHERE id = $1`, second)
	if s.a.Count(`SELECT COUNT(*) FROM listening_check_list WHERE holds`) != 0 {
		t.Error("a check holds for files that are gone")
	}

	old := listOf(s.Browser, "/v1/admin/audio-files?surah=112&current=false&reciter_id="+fr)
	if len(old) != 2 || old[1]["sha256"] != shaOf(third) || old[1]["superseded_at"] == nil || old[1]["is_current"] != false {
		t.Fatalf("what was replaced: %v", old)
	}
	if !bytes.Equal(bytesAt(t, s.Send(200, "GET", "/v1/admin/audio-files/"+old[1]["id"].(string)+"/address", nil)["url"]), third) {
		t.Error("a file that was replaced is not what it was")
	}

	// Arabic: every Ayah for itself, and the Bismillah is the Surah's own.
	if got := places(s.surah(ar, 108, "")); !slices.Equal(got, []string{"0-0:-", "1-1:-", "2-2:-", "3-3:-"}) {
		t.Errorf("%v", got)
	}
	if up := s.takes(ar, 108, 1, 1, nil, first); up["read_from"] != nil || up["evidence"] != "" {
		t.Errorf("%v", up)
	}
	for _, path := range []string{audioAt(ar, 108, 1, 1, read), audioAt(ar, 108, 1, 1, url.Values{"evidence_note": {"x"}})} {
		s.refuses(422, "validation_failed", path, first)
	}
	s.Refused(422, "validation_failed", "GET", "/v1/admin/reciters/"+ar+"/surahs?text_version_id="+v1, nil)

	// The same file at two places: most likely one is wrong. Not between Reciters, and not between two Bismillahs.
	twins := func(reciter string, surah, at int) string {
		f := s.surah(reciter, surah, "")["passages"].([]any)[at].(fields)["file"].(fields)
		return fmt.Sprintf("%v%v", f["findings"], f["same_bytes_as"])
	}
	if got := twins(ar, 108, 1); got != "[][]" {
		t.Errorf("one file: %s", got)
	}
	s.takes(ar, 108, 2, 2, nil, first)
	if got := twins(ar, 108, 1); got != "[same_bytes][map[ayah_from:2 ayah_to:2 same_words:false surah:108]]" {
		t.Errorf("the same file twice: %s", got)
	}
	for _, surah := range []int{108, 112} {
		s.takes(ar, surah, 0, 0, nil, tone(t, 6))
	}
	if got := twins(ar, 108, 0); got != "[][]" {
		t.Errorf("two Bismillahs: %s", got)
	}
	s.takes(ar, 1, 1, 1, nil, tone(t, 6))
	if got := twins(ar, 1, 0); got != "[same_bytes][map[ayah_from:0 ayah_to:0 same_words:true surah:108] map[ayah_from:0 ayah_to:0 same_words:true surah:112]]" {
		t.Errorf("a Bismillah that is an Ayah: %s", got)
	}

	// Two current files at one place are impossible, even for whoever gets around the triggers.
	if _, err := s.a.Pool.Exec(t.Context(), `WITH off AS (SELECT set_config('session_replication_role', 'replica', TRUE)), f AS (SELECT * FROM audio_files, off WHERE is_current AND reciter_id = $1 LIMIT 1)
		INSERT INTO audio_files SELECT (jsonb_populate_record(NULL::audio_files, to_jsonb(f) || jsonb_build_object('id', gen_random_uuid(), 'upload_id', gen_random_uuid()))).* FROM f`, ar); err == nil || !strings.Contains(err.Error(), "audio_files_one_is_current") {
		t.Errorf("two are current: %v", err)
	}

	// What the database itself refuses, whoever asks.
	id, upload := f["id"], up["id"]
	for why, sql := range map[string]string{
		"a file steps back for nothing": `UPDATE audio_files SET is_current = FALSE, superseded_at = NOW() WHERE is_current AND reciter_id = $1`,
		"it stepped back long ago":      `UPDATE audio_files SET is_current = FALSE, superseded_at = NOW() - INTERVAL '1 day' WHERE is_current AND reciter_id = $1`,
		"a Reciter is deleted":          `DELETE FROM reciters WHERE id = $1`,
		"published by hand":             `UPDATE reciters SET state = 'published' WHERE id = $1`,
		"read otherwise since long ago": `UPDATE audio_files SET is_current = FALSE, superseded_at = (SELECT read_since FROM reciters WHERE id = $1) WHERE is_current AND reciter_id = $1`,
	} {
		s.fails(why, sql, fr)
		s.fails(why, sql, ar)
	}
	empty := s.arabic("empty", nil)
	s.fails("an empty Reciter is deleted", `DELETE FROM reciters WHERE id = $1`, empty)
	s.fails("one without a whole Surah was published", `UPDATE reciters SET reading_fixed_at = NOW() WHERE id = $1`, empty)
	s.fails("one begins published", `INSERT INTO reciters SELECT (jsonb_populate_record(NULL::reciters, to_jsonb(r) || '{"slug": "x", "state": "published"}' || jsonb_build_object('id', gen_random_uuid()))).* FROM reciters r WHERE id = $1`, empty)
	if tag, err := s.a.Pool.Exec(t.Context(), `UPDATE reciters SET read_since = NOW() - INTERVAL '1 day' WHERE id = $1`, fr); err != nil || s.a.Count(`SELECT COUNT(*) FROM reciters WHERE read_since < NOW() - INTERVAL '1 hour'`) != 0 {
		t.Errorf("read_since is written by hand: %s, %v", tag, err)
	}
	// This much C5b needs, and the database lets it.
	s.a.Exec(`UPDATE reciters SET state = 'published', reading_fixed_at = NOW() WHERE id = $1 AND name = 'Maryam Example.'`, fr)
	if s.a.Count(`SELECT COUNT(*) FROM reciters WHERE state = 'published'`) != 1 {
		t.Error("a Reciter with a voice and a whole Surah cannot be published")
	}

	// A file is put where its upload says, and nowhere else.
	again := func(change string) error {
		t.Helper()
		tx, err := s.a.Pool.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(context.Background()) }()
		for _, sql := range []string{
			`SET LOCAL session_replication_role = replica`, `CREATE TEMP TABLE was ON COMMIT DROP AS SELECT * FROM audio_files WHERE upload_id = '` + upload.(string) + `'`,
			`DELETE FROM audio_files WHERE id IN (SELECT id FROM was)`, `UPDATE audio_uploads SET state = 'measured', finished_at = NULL WHERE id IN (SELECT upload_id FROM was)`,
			`SET LOCAL session_replication_role = origin`,
		} {
			if _, err := tx.Exec(t.Context(), sql); err != nil {
				t.Fatal(sql, err)
			}
		}
		_, err = tx.Exec(t.Context(), `INSERT INTO audio_files SELECT (jsonb_populate_record(NULL::audio_files, to_jsonb(was) || `+change+`)).* FROM was`)
		return err
	}
	if err := again(`'{}'`); err != nil {
		t.Fatalf("this proves nothing: %v", err)
	}
	for why, change := range map[string]string{
		"another Surah": `'{"surah_id": 110}'`, "another Ayah": `'{"ayah_from": 3, "ayah_to": 3}'`, "another Reciter": `jsonb_build_object('reciter_id', '` + ar + `'::UUID)`,
		"other words": `jsonb_build_object('text_sha256', repeat('0', 64))`, "another text": `'{"text_version_id": null, "evidence": "", "evidence_note": ""}'`,
		"another length": `'{"duration_ms": 5}'`, "other findings of the file": `'{"findings": ["cover"]}'`, "the file of another": `jsonb_build_object('upload_id', (SELECT id FROM audio_uploads WHERE reciter_id = '` + ar + `' LIMIT 1))`,
	} {
		if again(change) == nil {
			t.Errorf("a file is put somewhere else than its upload says: %s", why)
		}
	}
	for why, sql := range map[string]string{
		"another file":           `UPDATE audio_files SET sha256 = repeat('0', 64), object_key = 'audio/' || reciter_id || '/' || repeat('0', 64) || '.mp3' WHERE id = $1`,
		"another Ayah":           `UPDATE audio_files SET ayah_from = 2, ayah_to = 2 WHERE id = $1`,
		"another measure":        `UPDATE audio_files SET duration_ms = 5 WHERE id = $1`,
		"other findings":         `UPDATE audio_files SET findings = '{cover}' WHERE id = $1`,
		"a file is deleted":      `DELETE FROM audio_files WHERE id = $1`,
		"an old file comes back": `UPDATE audio_files SET is_current = TRUE, superseded_at = NULL WHERE NOT is_current AND $1::UUID IS NOT NULL`,
	} {
		s.fails(why, sql, id)
	}
	for why, sql := range map[string]string{
		"an upload of another Ayah":   `UPDATE audio_uploads SET ayah_from = 2, ayah_to = 2 WHERE id = $1`,
		"an upload of another text":   `UPDATE audio_uploads SET text_sha256 = repeat('0', 64) WHERE id = $1`,
		"an upload is deleted":        `DELETE FROM audio_uploads WHERE id = $1`,
		"it is measured again":        `UPDATE audio_uploads SET measures = '{}' WHERE id = $1`,
		"it is refused afterwards":    `UPDATE audio_uploads SET state = 'refused', problem_code = 'x', problem = 'y' WHERE id = $1`,
		"its file is let go":          `UPDATE audio_uploads SET let_go_at = NOW() WHERE id = $1`,
		"a check of other files":      `INSERT INTO listening_checks (reciter_id, surah_id, listened_by, is_not_the_narrator, listened_to_all, files_sha256) SELECT reciter_id, 112, 'Y', TRUE, TRUE, repeat('0', 64) FROM audio_uploads WHERE id = $1`,
		"all files at once":           `TRUNCATE audio_files CASCADE`,
		"a check begins to hold anew": `UPDATE listening_checks SET ended_at = NULL WHERE ended_at IS NOT NULL AND $1::UUID IS NOT NULL`,
	} {
		if strings.HasPrefix(sql, "TRUNCATE") {
			s.fails(why, sql)
			continue
		}
		s.fails(why, sql, upload)
	}
}

// REC-1 to REC-3, REC-12, REC-13, SRC-6, SRC-7: who can be a Reciter, and what of it lasts.
func TestReciters(t *testing.T) {
	s := atStudio(t)
	fr, ar := idOfLanguage(s.Browser, "fr"), idOfLanguage(s.Browser, "ar")
	good := fields{"slug": "a-voice", "name": "Amina Example", "language_id": fr, "source_id": s.source, "edition_id": s.edition,
		"kind": "hosted", "commissioned": false, "reads_added": false, "reads_notes": false, "reads_bismillah": false}
	arabic := with(with(good, ofArabic), fields{"slug": "a-reciter", "language_id": ar})
	at := "/v1/admin/reciters"
	for name, c := range map[string]struct {
		code string
		body fields
	}{
		"no name":                     {"validation_failed", with(good, fields{"name": nil})},
		"a blank name":                {"validation_failed", with(good, fields{"name": " \u200b "})},
		"named and not named":         {"validation_failed", with(good, fields{"not_named": true})},
		"recorded for us, by nobody":  {"validation_failed", with(good, fields{"name": nil, "not_named": true, "commissioned": true})},
		"a translation of nothing":    {"validation_failed", with(good, fields{"edition_id": nil})},
		"another Language":            {"validation_failed", with(good, fields{"language_id": idOfLanguage(s.Browser, "en")})},
		"no Language":                 {"validation_failed", with(good, fields{"language_id": uuid.NewString()})},
		"no such Edition":             {"validation_failed", with(good, fields{"edition_id": uuid.NewString()})},
		"no such Source":              {"validation_failed", with(good, fields{"source_id": uuid.NewString()})},
		"added words not answered":    {"validation_failed", with(good, fields{"reads_added": nil})},
		"notes not answered":          {"validation_failed", with(good, fields{"reads_notes": nil})},
		"the Bismillah not answered":  {"validation_failed", with(good, fields{"reads_bismillah": nil})},
		"a translation with a style":  {"validation_failed", with(good, fields{"style": "murattal"})},
		"a translation read by a man": {"validation_failed", with(good, fields{"read_by_a_man": true})},
		"a bad slug":                  {"validation_failed", with(good, fields{"slug": "A Voice"})},
		"neither hosted nor streamed": {"validation_failed", with(good, fields{"kind": "live"})},
		"Arabic from an Edition":      {"validation_failed", with(arabic, fields{"edition_id": s.edition})},
		"Arabic without a style":      {"validation_failed", with(arabic, fields{"style": nil})},
		"Arabic without a riwayah":    {"validation_failed", with(arabic, fields{"riwayah": nil})},
		"another reading":             {"riwayah_not_supported", with(arabic, fields{"riwayah": "warsh"})},
		"Arabic with added words":     {"validation_failed", with(arabic, fields{"reads_added": false})},
		"Arabic, not said by whom":    {"not_read_by_a_man", with(arabic, fields{"read_by_a_man": nil})},
		"Arabic, not by a man":        {"not_read_by_a_man", with(arabic, fields{"read_by_a_man": false})},
	} {
		if status, p := s.Do("POST", at, c.body); status != 422 || p["code"] != c.code {
			t.Errorf("%s: %d %v", name, status, p)
		}
	}
	one := s.Send(201, "POST", at, good)
	id := one["id"].(string)
	// Hundreds of thousands of rows are only listed for one Reciter, or one upload.
	s.Refused(422, "validation_failed", "GET", "/v1/admin/audio-files", nil)
	s.Refused(422, "reciter_or_batch_missing", "GET", "/v1/admin/audio-uploads", nil)
	if one["state"] != "draft" || one["language"] != "fr" || one["source_slug"] != "example-press" || one["edition_title"] != "The meanings" || one["is_confirmed"] != false ||
		one["reading_is_fixed"] != false || one["style"] != nil || one["reads_added"] != false {
		t.Errorf("%v", one)
	}
	s.Refused(409, "slug_taken", "POST", at, good)
	recitation := s.Send(201, "POST", at, arabic)
	if recitation["edition_id"] != nil || recitation["riwayah"] != "hafs" || recitation["reads_added"] != nil {
		t.Errorf("%v", recitation)
	}
	// A female voice reads a translation, and the publisher may not name it (SRC-7).
	unnamed := s.Send(201, "POST", at, with(good, fields{"slug": "z-unnamed", "name": nil, "not_named": true}))
	if unnamed["name"] != nil {
		t.Errorf("%v", unnamed)
	}

	path := at + "/" + id
	if one := s.Send(200, "PATCH", path, fields{"name": " Amina  Example-Doe "}); one["name"] != "Amina  Example-Doe" {
		t.Errorf("%v", one)
	}
	s.Refused(422, "validation_failed", "PATCH", path, fields{"name": "x", "not_named": true})
	s.Refused(422, "validation_failed", "PATCH", path, fields{"name": " "})
	for _, lasts := range []string{"slug", "language_id", "source_id", "edition_id", "kind", "commissioned", "style", "riwayah"} {
		s.Refused(422, "validation_failed", "PATCH", path, fields{lasts: good[lasts]})
	}
	s.Refused(422, "validation_failed", "PATCH", at+"/"+recitation["id"].(string), fields{"reads_added": true})
	if one := s.Send(200, "PATCH", path, fields{"reads_added": true}); one["reads_added"] != true {
		t.Errorf("without a file it may change: %v", one)
	}
	for why, sql := range map[string]string{
		"another slug":    `UPDATE reciters SET slug = 'x' WHERE id = $1`,
		"another Edition": `UPDATE reciters SET edition_id = '` + newEdition(s.Browser, s.source, "another") + `' WHERE id = $1`,
		"another kind":    `UPDATE reciters SET kind = 'streamed' WHERE id = $1`,
		"another Source":  `UPDATE reciters SET source_id = gen_random_uuid() WHERE id = $1`,
	} {
		s.fails(why, sql, id)
	}

	if one := s.Send(200, "POST", path+"/disable", nil); one["state"] != "disabled" {
		t.Errorf("%v", one)
	}
	s.Refused(409, "wrong_state", "POST", path+"/disable", nil)
	s.refuses(409, "wrong_state", audioAt(id, 1, 1, 1, stated(uuid.NewString())), tone(t, 1))
	for filter, n := range map[string]int{
		"": 3, "?state=disabled": 1, "?state=draft": 2, "?language=ar": 1, "?language=de": 0, "?edition_id=" + s.edition: 2, "?source_id=" + s.source: 3,
		"?search=EXAMPLE-DOE": 1, "?search=z-unn": 1, "?search=%25": 0,
	} {
		if l := listOf(s.Browser, at+filter); len(l) != n {
			t.Errorf("%q: %d, want %d", filter, len(l), n)
		}
	}
	if l := listOf(s.Browser, at); l[2]["id"] != unnamed["id"] {
		t.Errorf("the one without a name does not stand at the end: %v", l)
	}
	if one := s.Send(200, "POST", path+"/enable", nil); one["state"] != "draft" {
		t.Errorf("%v", one)
	}
	s.Refused(409, "wrong_state", "POST", path+"/enable", nil)

	// What is streamed keeps no file here.
	streamed := s.reciter("streamed", fields{"kind": "streamed"})
	s.refuses(409, "reciter_is_streamed", audioAt(streamed, 1, 1, 1, stated(uuid.NewString())), tone(t, 1))
	s.refuses(409, "reciter_is_streamed", zipAt(streamed, 1, stated(uuid.NewString())), tone(t, 1))

	arabicStream := s.arabic("arabic-stream", fields{"kind": "streamed"})
	stream := func(change string) string {
		return `INSERT INTO audio_files SELECT (jsonb_populate_record(NULL::audio_files, jsonb_build_object('id', gen_random_uuid(), 'reciter_id', $1::UUID, 'kind', 'streamed', 'surah_id', 112,
			'ayah_from', 1, 'ayah_to', 1, 'url', 'https://example.org/112001.mp3', 'sha256', repeat('0', 64), 'bytes', 1000, 'duration_ms', 1000, 'loudness_lufs', -18, 'true_peak_db', -3, 'bit_rate', 128000,
			'sample_rate', 44100, 'channels', 1, 'silence_start_ms', 0, 'silence_end_ms', 0, 'silence_inside_ms', 0, 'full_scale_samples', 0, 'noise_db', -60, 'abrupt_end', FALSE, 'tag_bytes', 0, 'stray_bytes', 0,
			'findings', '[]'::JSONB, 'evidence', '', 'evidence_note', '', 'text_sha256', (SELECT sha256 FROM ayahs WHERE surah_id = 112 AND number = 1), 'is_current', TRUE, 'created_at', NOW()) || ` + change + `)).*`
	}
	for why, change := range map[string]string{
		"for other words": `jsonb_build_object('text_sha256', repeat('0', 64))`, "for another Ayah": `'{"ayah_from": 2, "ayah_to": 2}'`, "for two": `'{"ayah_to": 2}'`, "for a voice that is hosted": `jsonb_build_object('reciter_id', '` + recitation["id"].(string) + `'::UUID)`,
	} {
		s.fails("a streamed file "+why, stream(change), arabicStream)
	}
	s.a.Exec(stream(`'{}'`), arabicStream)

	// While the Edition has no text there is nothing to record, and that is no error to look at.
	if all := s.Send(200, "GET", path+"/surahs", nil); len(all["items"].([]any)) != 0 || all["text_version_id"] != nil {
		t.Errorf("%v", all)
	}
	if one := s.surah(id, 1, ""); len(one["passages"].([]any)) != 0 {
		t.Errorf("%v", one)
	}

	// A Source that is not approved takes no file; one that is purged, nothing at all.
	for _, state := range []string{"refused", "withdrawn"} {
		withoutTriggers(t, s.a, `UPDATE sources SET state = $1 WHERE id = $2`, state, s.source)
		s.refuses(409, "wrong_state", audioAt(recitation["id"].(string), 1, 1, 1, nil), tone(t, 1))
	}
}

// SRC-6, CMP-2: that a voice is human is written down with its letter, and for our own
// recordings with samples of the raw takes.
func TestVoiceConfirmations(t *testing.T) {
	s := atStudio(t)
	voice, ours, other := s.reciter("theirs", nil), s.reciter("ours", fields{"commissioned": true}), s.reciter("also-ours", fields{"commissioned": true})
	doc := s.Upload(201, "/v1/admin/sources/"+s.source+"/permission-documents", letter)["document"]
	foreign := s.Upload(201, "/v1/admin/sources/"+approvedSource(s.Browser, "other")+"/permission-documents", append(letter, '\n'))["document"]
	good := fields{"confirmed_by": "Yusuf Example, head of audio", "confirmed_on": inDays(-3), "document": doc, "document_name": "Letter of May.pdf"}
	at := func(reciter string) string { return "/v1/admin/reciters/" + reciter + "/voice-confirmations" }
	for _, bad := range []fields{
		{"confirmed_by": " "}, {"confirmed_by": nil}, {"confirmed_on": inDays(2)}, {"confirmed_on": nil}, {"document_name": " "}, {"document": nil},
	} {
		s.Refused(422, "validation_failed", "POST", at(voice), with(good, bad))
	}
	for _, missing := range []any{foreign, "nothing.pdf", "../../x.pdf"} {
		if status, p := s.Do("POST", at(voice), with(good, fields{"document": missing})); status != 422 {
			t.Errorf("%v: %d %v", missing, status, p)
		}
	}
	confirmed := func(reciter string) any {
		return s.Send(200, "GET", "/v1/admin/reciters/"+reciter, nil)["is_confirmed"]
	}
	one := s.Send(201, "POST", at(voice), good)
	if one["confirmed_by"] != "Yusuf Example, head of audio" || one["created_by_name"] != "Amina" || one["commissioned"] != false || len(one["takes"].([]any)) != 0 || confirmed(voice) != true {
		t.Errorf("%v", one)
	}

	// Our own needs the takes, those of a publisher have none.
	takes := func(reciter string) string { return "/v1/admin/reciters/" + reciter + "/raw-takes" }
	wav := append([]byte("RIFF\x24\x00\x00\x00WAVEfmt "), make([]byte, 40)...)
	flac := append([]byte("fLaC\x00\x00\x00\x22"), make([]byte, 40)...)
	s.refuses(409, "not_our_recording", takes(voice), wav)
	s.refuses(422, "take_unusable", takes(ours), letter)
	s.refuses(422, "take_unusable", takes(ours), []byte("RIFF"))
	var names []string
	for kind, file := range map[string][]byte{"audio/wav": wav, "audio/flac": flac, "audio/mpeg": tone(t, 1)} {
		take := s.Upload(201, takes(ours), file)
		if take["content_type"] != kind || take["bytes"] != float64(len(file)) {
			t.Errorf("%v", take)
		}
		names = append(names, take["take"].(string))
	}
	s.Refused(422, "take_missing", "POST", at(voice), with(good, fields{"takes": names}))
	for _, day := range []string{"1066-10-14", "1999-12-31"} {
		s.Refused(422, "validation_failed", "POST", at(voice), with(good, fields{"confirmed_on": day}))
	}
	// Ours is signed by the narrator, by name.
	s.Refused(422, "signed_by_another", "POST", at(ours), with(good, fields{"takes": names}))
	signed := with(good, fields{"confirmed_by": "voice of OURS."})
	s.Refused(422, "validation_failed", "POST", at(ours), signed)
	s.Refused(422, "take_missing", "POST", at(other), with(good, fields{"confirmed_by": "Voice of also-ours", "takes": names[:1]})) // of another Reciter
	s.Refused(422, "take_missing", "POST", at(ours), with(signed, fields{"takes": []string{"../x.wav"}}))
	own := s.Send(201, "POST", at(ours), with(signed, fields{"takes": names}))
	if len(own["takes"].([]any)) != 3 {
		t.Errorf("%v", own)
	}
	evidence := s.Send(200, "GET", "/v1/admin/voice-confirmations/"+own["id"].(string)+"/evidence", nil)
	if !bytes.Equal(bytesAt(t, evidence["document"].(fields)["url"]), letter) || len(evidence["takes"].([]any)) != 3 {
		t.Errorf("%v", evidence)
	}
	for i, take := range evidence["takes"].([]any) {
		if got := own["takes"].([]any)[i].(string); !strings.HasPrefix(got, shaOf(bytesAt(t, take.(fields)["url"]))) {
			t.Errorf("%s is another sample", got)
		}
	}

	// After another name the narrator signs anew; another way to write it is none. What a
	// publisher signed for goes on.
	rename := func(reciter, name string) {
		t.Helper()
		s.Send(200, "PATCH", "/v1/admin/reciters/"+reciter, fields{"name": name})
	}
	if rename(ours, "Voice of Ours"); confirmed(ours) != true {
		t.Error("the same name ends a confirmation")
	}
	if rename(ours, "Bilal Example"); confirmed(ours) != false {
		t.Error("what one narrator signed counts for another one")
	}
	if l := listOf(s.Browser, at(ours)); l[0]["withdrawn_at"] == nil || l[0]["withdrawn_by_name"] != "Amina" || l[0]["withdrawn_reason"] == "" {
		t.Errorf("%v", l)
	}
	s.Refused(422, "signed_by_another", "POST", at(ours), with(signed, fields{"takes": names}))
	if s.Send(201, "POST", at(ours), with(signed, fields{"confirmed_by": "Bilal Example", "takes": names})); confirmed(ours) != true {
		t.Error("signed anew, and it does not count")
	}
	if status, p := s.meanwhile(`UPDATE reciters SET name = 'Maryam Example' WHERE id = $1`, ours, func(b *apptest.Browser) (int, fields) {
		return b.Do("POST", at(ours), with(signed, fields{"confirmed_by": "Bilal Example", "takes": names}))
	}); status != 422 || p["code"] != "signed_by_another" {
		t.Errorf("renamed while the statement came in: %d %v", status, p)
	}
	if rename(voice, "Somebody Else"); confirmed(voice) != true {
		t.Error("the letter of a publisher ends with another name")
	}

	// It is withdrawn and never changed or deleted.
	path := "/v1/admin/voice-confirmations/" + one["id"].(string)
	s.Refused(422, "validation_failed", "POST", path+"/withdraw", fields{"reason": " "})
	if w := s.Send(200, "POST", path+"/withdraw", fields{"reason": "They found a synthetic voice."}); w["withdrawn_by_name"] != "Amina" || w["withdrawn_reason"] != "They found a synthetic voice." {
		t.Errorf("%v", w)
	}
	s.Refused(409, "already_withdrawn", "POST", path+"/withdraw", fields{"reason": "r"})
	if confirmed(voice) != false {
		t.Error("a withdrawn confirmation still counts")
	}
	second := s.Send(201, "POST", at(voice), good)["id"]
	if l := listOf(s.Browser, at(voice)); len(l) != 2 || l[0]["id"] != second {
		t.Errorf("%v", l)
	}
	for _, sql := range []string{
		`UPDATE voice_confirmations SET confirmed_by = 'X' WHERE id = $1`, `DELETE FROM voice_confirmations WHERE id = $1`,
		`UPDATE voice_confirmations SET withdrawn_at = NULL, withdrawn_reason = '' WHERE withdrawn_at IS NOT NULL AND $1::UUID IS NOT NULL`,
	} {
		s.fails(sql, sql, second)
	}
	viewer := s.a.SignUp(email, password)
	s.a.Grant(email, "Viewers", "reciter:view", "reciter:update")
	viewer.Refused(403, "insufficient_permissions", "GET", "/v1/admin/voice-confirmations/"+second.(string)+"/evidence", nil)
	viewer.Refused(403, "insufficient_permissions", "POST", "/v1/admin/voice-confirmations/"+second.(string)+"/withdraw", fields{"reason": "r"})
}

// S32, S46, contracts 4: nobody can put a recording to a text without saying that it was read.
func TestWhichTextWasRead(t *testing.T) {
	s := atStudio(t)
	rows := recited()
	textstest.Set(rows, 1, 1, func(r *textstest.Ayah) { r.Text, r.Notes = "Belo[1] doru vanika.", "[1] Kelu nori." })
	textstest.Set(rows, 108, 2, func(r *textstest.Ayah) { r.Text, r.Notes = "[Balo doru vani][1]", "[1] Teko lumi." })
	v1 := s.text("1.0.0", "2020-01-10", rows)
	textstest.Set(rows, 108, 1, func(r *textstest.Ayah) { r.Text = "Zanu korvi delta fomi." })
	textstest.Set(rows, 110, 1, func(r *textstest.Ayah) { r.Text, r.Notes = "Zanu korvi delta[1].", "[1] Mora beno." })
	v2 := s.text("2.0.0", "2024-01-10", rows)
	textstest.Set(rows, 110, 1, func(r *textstest.Ayah) { r.Notes = "[1] Mora sefi." })
	textstest.Set(rows, 1, 1, func(r *textstest.Ayah) { r.Notes = "[1] Kelu saro." })
	v3 := s.text("3.0.0", "2025-01-10", rows)
	voice, notes, added := s.reciter("a-voice", nil), s.reciter("with-notes", fields{"reads_notes": true}), s.reciter("with-added", fields{"reads_added": true, "reads_bismillah": false})
	ours := s.reciter("ours", fields{"commissioned": true})
	file := tone(t, 1)

	but := func(change ...string) url.Values {
		q := stated(v1)
		for i := 0; i < len(change); i += 2 {
			q.Del(change[i])
			for _, v := range strings.Fields(change[i+1]) {
				q.Add(change[i], v)
			}
		}
		return q
	}
	since := func(day, versions string) url.Values {
		return but("evidence", "same_words", "recorded_on", day, "versions", versions)
	}
	other := newEdition(s.Browser, s.source, "of-another")
	foreign := drafted(s.Browser, other, textstest.CSV("another", "1.0.0", "2020-01-10", textstest.Whole(2)))
	unchecked := imported(s.Browser, other, textstest.CSV("another", "1.1.0", "2021-01-10", recited()))
	waitFor(s.Browser, unchecked, "checking")

	for name, c := range map[string]struct {
		reciter         string
		surah, from, to int
		read            url.Values
		code            string
	}{
		"no text":                         {voice, 112, 1, 1, but("read_from", ""), "read_from_missing"},
		"no evidence":                     {voice, 112, 1, 1, but("evidence", ""), "evidence_missing"},
		"no note":                         {voice, 112, 1, 1, but("evidence_note", ""), "evidence_missing"},
		"nothing at all":                  {voice, 112, 1, 1, nil, "read_from_missing"},
		"another evidence":                {voice, 112, 1, 1, but("evidence", "assumed"), "validation_failed"},
		"our recording, which it is not":  {voice, 112, 1, 1, but("evidence", "own_recording"), "not_our_recording"},
		"a statement with a day":          {voice, 112, 1, 1, but("recorded_on", "2023-01-01"), "validation_failed"},
		"a statement with versions":       {voice, 112, 1, 1, but("versions", "1.0.0"), "validation_failed"},
		"no such text":                    {voice, 112, 1, 1, but("read_from", uuid.NewString()), "text_missing"},
		"the text of another Edition":     {voice, 112, 1, 1, but("read_from", foreign), "text_missing"},
		"a text that is still checked":    {voice, 112, 1, 1, but("read_from", unchecked), "text_missing"},
		"half of a passage":               {voice, 112, 3, 3, stated(v1), "not_a_passage"},
		"two passages in one":             {voice, 112, 1, 2, stated(v1), "not_a_passage"},
		"backwards":                       {voice, 112, 2, 1, stated(v1), "not_a_passage"},
		"an Ayah that there is not":       {voice, 112, 5, 5, stated(v1), "not_a_passage"},
		"a Bismillah in 1":                {voice, 1, 0, 0, stated(v1), "not_a_passage"},
		"a Bismillah in 9":                {voice, 9, 0, 0, stated(v1), "not_a_passage"},
		"a Bismillah that is not read":    {added, 112, 0, 0, stated(v1), "not_a_passage"},
		"added words that are not read":   {voice, 108, 2, 2, stated(v1), "nothing_to_read"},
		"the day is not known":            {voice, 112, 1, 1, since("", "1.0.0 2.0.0 3.0.0"), "recording_day_unknown"},
		"a day to come":                   {voice, 112, 1, 1, since(inDays(3), "1.0.0 2.0.0 3.0.0"), "validation_failed"},
		"no versions named":               {voice, 112, 1, 1, since("2023-01-01", ""), "text_version_not_named"},
		"one that is not named":           {voice, 112, 1, 1, since("2023-01-01", "1.0.0 3.0.0"), "text_version_not_named"},
		"one that we do not have":         {voice, 112, 1, 1, since("2023-01-01", "1.0.0 1.5.0 2.0.0 3.0.0"), "text_version_missing"},
		"before the first that we have":   {voice, 112, 1, 1, since("2019-01-01", "1.0.0 2.0.0 3.0.0"), "text_version_missing"},
		"the words changed since":         {voice, 108, 1, 1, since("2023-01-01", "1.0.0 2.0.0 3.0.0"), "words_changed"},
		"and in another Ayah of it":       {voice, 108, 3, 3, since("2023-01-01", "1.0.0 2.0.0 3.0.0"), "words_changed"},
		"read from one that came later":   {voice, 112, 1, 1, reading(since("2023-01-01", "1.0.0 2.0.0 3.0.0"), "read_from", v2), "validation_failed"},
		"a note that is read has changed": {notes, 110, 2, 2, reading(since("2024-05-01", "2.0.0 3.0.0"), "read_from", v2), "words_changed"},
		"or that of the Bismillah":        {notes, 112, 1, 1, since("2023-01-01", "1.0.0 2.0.0 3.0.0"), "words_changed"},
	} {
		if p := s.Upload(422, audioAt(c.reciter, c.surah, c.from, c.to, c.read), file); p["code"] != c.code {
			t.Errorf("%s: %v, want %s", name, p, c.code)
		}
	}
	if n := s.a.Count(`SELECT COUNT(*) FROM audio_uploads`); n != 0 {
		t.Fatalf("%d uploads are there after nothing but refusals", n)
	}

	up := s.takes(voice, 112, 1, 1, since("2023-01-01", "3.0.0 1.0.0 2.0.0"), file)
	if up["evidence"] != "same_words" || up["recorded_on"] != "2023-01-01" || up["read_from"] != v1 {
		t.Errorf("%v", up)
	}
	s.takes(voice, 110, 2, 2, reading(since("2024-05-01", "2.0.0 3.0.0"), "read_from", v2), tone(t, 2)) // the notes are not read
	s.takes(added, 108, 2, 2, stated(v1), tone(t, 3))

	// S87: what a voice reads that reads the notes is another thing after another note, and it
	// does not move to the new text by itself. Without a note it is the fingerprint of the words.
	s.takes(notes, 110, 1, 1, stated(v2), tone(t, 7))
	s.takes(notes, 110, 2, 2, stated(v2), tone(t, 8))
	s.takes(notes, 112, 0, 0, stated(v2), tone(t, 9))
	s.takes(voice, 110, 1, 1, stated(v2), tone(t, 7))
	s.takes(voice, 112, 0, 0, stated(v2), tone(t, 9))
	for _, c := range []struct {
		reciter, version string
		first, bismillah []byte
	}{{notes, v2, tone(t, 7), tone(t, 9)}, {notes, v3, nil, nil}, {voice, v2, tone(t, 7), tone(t, 9)}, {voice, v3, tone(t, 7), tone(t, 9)}, {notes, v1, nil, tone(t, 9)}} {
		if got := places(s.surah(c.reciter, 110, c.version)); got[1] != place(1, 1, c.first) {
			t.Errorf("110:1 of the text %s: %s", c.version, got[1])
		}
		if got := places(s.surah(c.reciter, 112, c.version)); got[0] != place(0, 0, c.bismillah) {
			t.Errorf("the Bismillah of 112 in the text %s: %s", c.version, got[0])
		}
	}
	// A Surah is whole for the words that its files were read from, and for no others.
	s.takes(notes, 110, 3, 3, stated(v2), tone(t, 10))
	if one, two := s.surah(notes, 110, v2)["files_sha256"], s.surah(notes, 110, v3)["files_sha256"]; one == nil || two != nil {
		t.Errorf("110 as a whole: %v in the text that was read, %v in the other", one, two)
	}
	for _, c := range []struct {
		surah, from int
		notes       string
	}{{110, 1, "[1] Mora beno."}, {112, 1, ""}, {112, 0, "[1] Kelu nori."}} {
		of, at := c.surah, c.from
		if at == 0 {
			of, at = 1, 1
		}
		var words, got string
		if err := s.a.Pool.QueryRow(t.Context(), `SELECT g.spoken_without_added_sha256, p.text_sha256 FROM segments g, reciter_passages($1, $2, $3) p
			WHERE g.text_version_id = $2 AND g.surah_id = $4 AND g.ayah_from = $5 AND p.ayah_from = $6`, notes, v2, c.surah, of, at, c.from).Scan(&words, &got); err != nil {
			t.Fatal(err)
		}
		if c.notes != "" {
			words = shaOf([]byte(words + "\x00" + c.notes))
		}
		if got != words {
			t.Errorf("%d:%d: %s, want %s", c.surah, c.from, got, words)
		}
	}
	// Only added words, and a note: with the words left out nothing is read there (S88).
	if n := s.a.Count(`SELECT COUNT(*) FROM reciter_passages($1, $2, 108::SMALLINT) p WHERE ayah_from = 2 AND NOT is_read(text_sha256)`, notes, v2); n != 1 {
		t.Error("108:2 counts as read")
	}
	s.takes(ours, 112, 1, 1, but("evidence", "own_recording"), file)

	// Where the words are the same, a file is good for every text. Where not, it is not shown for
	// the other one, and both stay side by side (REC-10).
	old, recent := tone(t, 4), tone(t, 5)
	s.takes(voice, 108, 1, 1, stated(v1), old)
	for version, want := range map[string]string{v1: place(1, 1, file), v2: place(1, 1, file), v3: place(1, 1, file)} {
		if got := places(s.surah(voice, 112, version)); got[1] != want {
			t.Errorf("%s of %s", got, version)
		}
	}
	look := func(version string) (string, []any, any) {
		one := s.surah(voice, 108, version)
		all := s.Send(200, "GET", "/v1/admin/reciters/"+voice+"/surahs?text_version_id="+version, nil)["items"].([]any)[107].(fields)
		return places(one)[1], one["others"].([]any), all["other_text"]
	}
	if at, others, n := look(v2); at != place(1, 1, nil) || len(others) != 1 || n != 1.0 {
		t.Errorf("a file for other words counts for this text: %s %v %v", at, others, n)
	}
	s.takes(voice, 108, 1, 1, stated(v3), recent)
	for version, want := range map[string][]byte{v1: old, v2: recent, v3: recent} {
		if at, others, n := look(version); at != place(1, 1, want) || len(others) != 1 || n != 1.0 {
			t.Errorf("%s: %s, %d others, %v", version, at, len(others), n)
		}
	}
	if got := s.surah(voice, 108, ""); got["text_version_id"] != v3 {
		t.Errorf("without a word it is not the newest: %v", got["text_version_id"])
	}
	if one := s.surah(voice, 108, v1)["passages"].([]any)[2].(fields); one["is_read"] != false {
		t.Errorf("108:2 has only added words: %v", one)
	}
	s.Refused(422, "text_missing", "GET", "/v1/admin/reciters/"+voice+"/surahs/108?text_version_id="+foreign, nil)
	s.Refused(422, "text_missing", "GET", "/v1/admin/reciters/"+voice+"/surahs?text_version_id="+foreign, nil)

	// The database asks once more.
	s.fails("a fingerprint of other words", `INSERT INTO audio_uploads (batch_id, reciter_id, surah_id, ayah_from, ayah_to, object_key, bytes, sha256, text_version_id, evidence, evidence_note, text_sha256)
		SELECT gen_random_uuid(), reciter_id, surah_id, ayah_from, ayah_to, object_key, bytes, sha256, $1::UUID, evidence, evidence_note, text_sha256 FROM audio_uploads WHERE surah_id = 108 AND text_version_id = $2`, v2, v1)

	// What was read in one way does not count as read in another (REC-14).
	path := "/v1/admin/reciters/" + voice
	s.fails("another way of reading with files", `UPDATE reciters SET reads_added = TRUE WHERE id = $1`, voice)
	differently := fields{"reads_added": true, "name": "Another Voice"}
	p := s.Send(409, "PATCH", path, differently)
	if p["code"] != "files_would_be_discarded" || p["errors"].([]any)[0].(fields)["message"] != "6" {
		t.Errorf("%v", p)
	}
	s.Refused(409, "files_would_be_discarded", "PATCH", path, with(differently, fields{"discards": 5}))
	s.a.StopWorker()
	waits := s.Upload(202, audioAt(voice, 112, 2, 2, stated(v1)), tone(t, 6))["batch_id"].(string)
	s.Refused(409, "files_would_be_discarded", "PATCH", path, with(differently, fields{"discards": 6}))
	if one := s.Send(200, "GET", path, nil); one["name"] != "Voice of a-voice" || one["reads_added"] != false {
		t.Errorf("a refusal changed something: %v", one)
	}
	if one := s.Send(200, "PATCH", path, with(differently, fields{"discards": 7})); one["reads_added"] != true {
		t.Errorf("%v", one)
	}
	s.ended(waits, "discarded")
	s.a.StartWorker()
	eventually(t, "the job of a discarded upload ends", func() bool {
		return s.a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'audio_measure' AND state NOT IN ('completed', 'cancelled')`) == 0
	})
	s.ended(waits, "discarded")
	if got := s.surah(voice, 112, v1); slices.ContainsFunc(places(got), func(p string) bool { return !strings.HasSuffix(p, ":-") }) || len(got["others"].([]any)) != 0 {
		t.Errorf("files that were read in another way still count: %v", got)
	}
	if n := len(listOf(s.Browser, "/v1/admin/audio-files?current=false&reciter_id="+voice)); n != 6 {
		t.Errorf("%d files are kept", n)
	}
	s.takes(voice, 108, 2, 2, stated(v1), file) // now it is read

	// From the first Surah that was published on, nothing of this changes any more.
	withoutTriggers(t, s.a, `UPDATE reciters SET reading_fixed_at = NOW() WHERE id = $1`, voice)
	s.Refused(409, "reading_is_fixed", "PATCH", path, fields{"reads_added": false, "discards": 1})
	unused := s.reciter("without-files", nil)
	withoutTriggers(t, s.a, `UPDATE reciters SET reading_fixed_at = NOW() WHERE id = $1`, unused)
	s.fails("a way of reading that is fixed", `UPDATE reciters SET reads_added = TRUE WHERE id = $1`, unused)
	s.fails("a fixed way of reading is open again", `UPDATE reciters SET reading_fixed_at = NULL WHERE id = $1`, voice)

	// A version that somebody refused here was released all the same, and cannot be compared: it
	// is named, whether the uploader knows of it or not. Once it was imported again it can be.
	last := s.reciter("the-last", nil)
	withoutTriggers(t, s.a, `UPDATE text_versions SET state = 'refused', reason = 'r' WHERE id = $1`, v2)
	for _, versions := range []string{"1.0.0 3.0.0", "1.0.0 2.0.0 3.0.0"} {
		p := s.refuses(422, "text_version_missing", audioAt(last, 112, 1, 1, since("2023-01-01", versions)), file)
		if !strings.Contains(p["detail"].(string), `"2.0.0", which was refused`) {
			t.Errorf("%v", p)
		}
	}
	withoutTriggers(t, s.a, `UPDATE text_versions SET version = '2.0.0' WHERE id = $1`, v3)
	s.takes(last, 112, 1, 1, since("2023-01-01", "1.0.0 2.0.0"), file)
	withoutTriggers(t, s.a, `UPDATE text_versions SET version = CASE id WHEN $1 THEN '3.0.0' ELSE version END, state = CASE id WHEN $2 THEN 'draft' ELSE state END, reason = '' WHERE id IN ($1, $2)`, v3, v2)

	// A text that was changed behind our back is not recorded.
	withoutTriggers(t, s.a, `UPDATE segments SET spoken_without_added_sha256 = repeat('0', 64) WHERE text_version_id = $1 AND surah_id = 103 AND ayah_from = 1`, v1)
	if status := s.Upload(409, audioAt(voice, 103, 2, 2, stated(v1)), file); status["code"] != "text_damaged" {
		t.Errorf("%v", status)
	}
	// One whose check was not passed is none, whatever stands in it, and neither is one that was refused.
	withoutTriggers(t, s.a, `UPDATE text_versions SET state = 'building', passed_at = NULL WHERE id = $1`, v3)
	s.refuses(422, "text_missing", audioAt(voice, 112, 1, 1, stated(v3)), file)
	change(s.Browser, 200, v1, "refuse", fields{"reason": "Another edition."})
	s.refuses(422, "text_missing", audioAt(voice, 112, 1, 1, stated(v1)), file)
}

func reading(q url.Values, name, value string) url.Values {
	q.Set(name, value)
	return q
}
