//go:build integration

package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"go.uber.org/fx"

	program "github.com/apudiu/quranprism/api/internal/app"
	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/recitation"
	"github.com/apudiu/quranprism/api/internal/platform/media/mediatest"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

var of112 = []string{"001.mp3", "002.mp3", "003-004.mp3"}

// withCover puts a picture into the tags in front of the sound.
func withCover(png, file []byte) []byte {
	picture := append([]byte("\x00image/png\x00\x03\x00"), png...)
	size := func(n int) []byte { return []byte{0, 0, byte(n >> 7), byte(n & 127)} }
	frame := append(append([]byte("APIC"), 0, 0, 0, byte(len(picture)), 0, 0), picture...)
	return slices.Concat([]byte("ID3\x03\x00\x00"), size(len(frame)), frame, file)
}

// ADM-8, ADM-9, REC-11: what arrives is refused with words that help, and nothing of it stays.
func TestUploadsThatAreRefused(t *testing.T) {
	s := atStudio(t)
	read := stated(s.text("1.0.0", "2020-01-10", recited()))
	voice := s.reciter("a-voice", nil)
	good := [][]byte{tone(t, 1), tone(t, 2), tone(t, 3)}
	at := audioAt(voice, 112, 1, 1, read)
	for name, c := range map[string]struct {
		code string
		file []byte
	}{
		"no MP3":        {"not_mp3", letter},
		"a zip":         {"not_mp3", zipped(t, of112, good...)},
		"too few kbps":  {"bit_rate", mediatest.Tone{Kbps: 48}.Bytes(t)},
		"too many kbps": {"bit_rate", mediatest.Tone{Kbps: 320}.Bytes(t)},
		"cut off":       {"false_length", good[0][:len(good[0])/2]},
		"two in one":    {"false_length", append(bytes.Clone(good[0]), good[0]...)},
	} {
		if p := s.Upload(422, at, c.file); p["code"] != c.code || len(p["detail"].(string)) < 30 {
			t.Errorf("%s: %v, want %s", name, p, c.code)
		}
	}
	for _, kbps := range []int{64, 192} {
		s.takes(voice, 112, 1, 1, read, mediatest.Tone{Kbps: kbps, Args: untagged}.Bytes(t))
	}
	large := append(bytes.Clone(good[0]), make([]byte, 5<<20)...)
	s.refuses(413, "audio_too_large", at, large)
	if p := s.Upload(422, audioAt(voice, 112, 3, 4, read), large); p["code"] == "audio_too_large" {
		t.Errorf("two Ayahs have twice as much room: %v", p)
	}
	p := s.Upload(422, at, nil)
	if p["code"] != "validation_failed" && p["code"] != "not_mp3" {
		t.Errorf("nothing at all: %v", p)
	}
	was := s.surah(voice, 112, "")

	zips := zipAt(voice, 112, read)
	for name, c := range map[string]struct {
		code, names string
		file        []byte
	}{
		"no zip":             {"zip_unreadable", "[]", good[0]},
		"a hole":             {"zip_refused", "[002.mp3]", zipped(t, []string{of112[0], of112[2]}, good[0], good[2])},
		"one too many":       {"zip_refused", "[004.mp3]", zipped(t, append(of112[:3:3], "004.mp3"), good[0], good[1], good[2], good[0])},
		"an unjoined one":    {"zip_refused", "[003.mp3]", zipped(t, []string{of112[0], of112[1], "003.mp3"}, good...)},
		"a folder":           {"zip_refused", `["112/001.mp3" 001.mp3]`, zipped(t, []string{"112/001.mp3", of112[1], of112[2]}, good...)},
		"one that is no MP3": {"zip_refused", "[002.mp3]", zipped(t, of112, good[0], letter, good[2])},
		"two that are wrong": {"zip_refused", "[001.mp3 003-004.mp3]", zipped(t, of112, letter, good[1], good[2][:9000])},
		"one that is large":  {"zip_refused", "[002.mp3]", zipped(t, of112, good[0], make([]byte, 5<<20+1), good[2])},
	} {
		if p := s.Upload(422, zips, c.file); p["code"] != c.code || fmt.Sprint(problems(p)) != c.names {
			t.Errorf("%s: %v, want %s %s", name, p, c.code, c.names)
		}
	}
	s.refuses(413, "audio_too_large", zipAt(voice, 108, read), append(zipped(t, of112, good...), make([]byte, 21<<20)...))
	s.refuses(422, "read_from_missing", zipAt(voice, 112, nil), nil)

	// Silence can only be found by decoding it, which the job does: then all of the zip is refused.
	silent := mediatest.Tone{DB: -99, Args: untagged}.Bytes(t)
	batch := s.Upload(202, zips, zipped(t, of112, good[0], silent, good[2]))
	if batch["files"] != 3.0 {
		t.Errorf("%v", batch)
	}
	why := map[string]int{}
	for _, u := range s.ended(batch["batch_id"].(string), "refused") {
		why[u["problem_code"].(string)]++
		if u["problem"] == "" || u["finished_at"] == nil {
			t.Errorf("%v", u)
		}
	}
	if why["no_sound"] != 1 || why["zip_refused"] != 2 {
		t.Errorf("%v", why)
	}
	now := s.surah(voice, 112, "")
	if !slices.Equal(places(now), places(was)) {
		t.Errorf("something of a refused zip was taken: %v, before %v", places(now), places(was))
	}
	if u := now["passages"].([]any)[2].(fields)["upload"].(fields); u["state"] != "refused" || u["problem_code"] != "no_sound" {
		t.Errorf("%v", u)
	}
	if all := s.Send(200, "GET", "/v1/admin/reciters/"+voice+"/surahs", nil)["items"].([]any)[111].(fields); all["refused"] != 3.0 || all["present"] != 1.0 || all["measuring"] != 0.0 {
		t.Errorf("%v", all)
	}
	s.fails("one of a zip alone", `UPDATE audio_uploads SET state = 'accepted' WHERE batch_id = $1`, batch["batch_id"])

	// And then the zip as it has to be: everything at once.
	batch = s.Upload(202, zips, zipped(t, append([]string{"000.mp3"}, of112...), append([][]byte{tone(t, 4)}, good...)...))
	s.ended(batch["batch_id"].(string), "accepted")
	one := s.surah(voice, 112, "")
	if want := []string{place(0, 0, tone(t, 4)), place(1, 1, good[0]), place(2, 2, good[1]), place(3, 4, good[2])}; !slices.Equal(places(one), want) || one["files_sha256"] == nil {
		t.Errorf("%v, want %v", places(one), want)
	}
	arabic := s.arabic("a-reciter", nil)
	s.refuses(422, "zip_refused", zipAt(arabic, 112, nil), zipped(t, of112, good...))
	s.ended(s.Upload(202, zipAt(arabic, 108, nil), zipped(t, []string{"003.mp3", "002.mp3", "001.mp3"}, good...))["batch_id"].(string), "accepted")
	if got, want := places(s.surah(arabic, 108, "")), []string{place(0, 0, nil), place(1, 1, good[2]), place(2, 2, good[1]), place(3, 3, good[0])}; !slices.Equal(got, want) {
		t.Errorf("%v, want %v", got, want)
	}

	// The picture in a file is shown to staff before anybody else sees it (S54).
	withPicture := withCover([]byte("\x89PNG\r\n\x1a\n and what a picture holds"), tone(t, 5))
	s.takes(voice, 108, 1, 1, read, withPicture)
	f := s.surah(voice, 108, "")["passages"].([]any)[1].(fields)["file"].(fields)
	if !slices.Contains(f["findings"].([]any), any("cover")) {
		t.Errorf("%v", f)
	}
	if c := s.Send(200, "GET", "/v1/admin/audio-files/"+f["id"].(string)+"/cover", nil); c["content_type"] != "image/png" || !strings.HasPrefix(c["data"].(string), "iVBORw0KGgo") {
		t.Errorf("%v", c)
	}
}

// A place has one file at a time, and it is the one that was uploaded last, whatever else
// happens: two at once, the jobs in another order, a worker that dies in between, one job twice.
func TestUploadsWhateverHappens(t *testing.T) {
	s := atStudio(t)
	read := stated(s.text("1.0.0", "2020-01-10", recited()))
	voice := s.reciter("a-voice", nil)
	at := audioAt(voice, 112, 1, 1, read)
	send := func(path string, file []byte) string { return s.Upload(202, path, file)["batch_id"].(string) }
	current := func() string { return places(s.surah(voice, 112, ""))[1] }
	one := func() {
		t.Helper()
		if n := s.a.Count(`SELECT COALESCE(MAX(n), 0) FROM (SELECT COUNT(*) AS n FROM audio_files WHERE is_current GROUP BY reciter_id, surah_id, ayah_from, ayah_to, text_sha256) x`); n > 1 {
			t.Errorf("%d current files at one place", n)
		}
	}

	// Many at once.
	var wg sync.WaitGroup
	batches := make([]string, 4) // as many as are taken at once
	files := make([][]byte, len(batches))
	for i := range batches {
		files[i] = tone(t, 10+i)
	}
	for i := range batches {
		wg.Go(func() {
			one := s.a.Browser()
			one.ActAs(s.Browser)
			status, answer := one.DoUpload(at, files[i])
			if status != 202 {
				t.Errorf("%d %v", status, answer)
			}
			batches[i] = fmt.Sprint(answer["batch_id"])
		})
	}
	wg.Wait()
	for _, id := range batches {
		s.ended(id, "accepted")
	}
	one()
	last := s.a.Rows(`SELECT sha256 FROM audio_uploads ORDER BY number DESC LIMIT 1`)[0][0]
	if got := current(); got != "1-1:"+last[:8] {
		t.Errorf("%s is current, and %s came last", got, last[:8])
	}
	if n := len(listOf(s.Browser, "/v1/admin/audio-files?reciter_id="+voice)); n != len(batches) {
		t.Errorf("%d files of %d are kept", n, len(batches))
	}

	// The first of two is measured after the second.
	s.a.StopWorker()
	early, late := send(at, tone(t, 1)), send(at, tone(t, 2))
	jobOf := `UPDATE river_job SET scheduled_at = NOW() + make_interval(hours => $2), state = CASE WHEN $2 > 0 THEN 'scheduled' ELSE 'available' END::river_job_state
		WHERE kind = 'audio_measure' AND (args ->> 'upload_id')::UUID IN (SELECT id FROM audio_uploads WHERE batch_id = $1)`
	s.a.Exec(jobOf, early, 2)
	s.a.StartWorker()
	s.ended(late, "accepted")
	if got := s.surah(voice, 112, "")["passages"].([]any)[1].(fields)["upload"]; got != nil {
		t.Errorf("the last one is done, so nothing is on its way: %v", got)
	}
	s.a.Exec(jobOf, early, 0)
	s.ended(early, "accepted")
	one()
	if got := current(); got != place(1, 1, tone(t, 2)) {
		t.Errorf("%s: the one that was measured last took the place of the one that was uploaded last", got)
	}

	// The worker dies at every step. What the database refuses to write in the first attempt was
	// not written, as if the program had ended there; the next attempt does it all again.
	zips := zipAt(voice, 112, read)
	bad := func(when, table string) (heal func()) {
		s.a.Exec(`CREATE SEQUENCE deaths`)
		s.a.Exec(`CREATE FUNCTION die() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
			IF nextval('deaths') = 1 THEN RAISE EXCEPTION 'the worker is dead'; END IF; RETURN NULL; END $$`)
		s.a.Exec(`CREATE TRIGGER die AFTER INSERT OR UPDATE ON ` + table + ` FOR EACH ROW WHEN (` + when + `) EXECUTE FUNCTION die()`)
		heal = sync.OnceFunc(func() {
			s.a.Exec(`DROP TRIGGER die ON ` + table)
			s.a.Exec(`DROP FUNCTION die()`)
			s.a.Exec(`DROP SEQUENCE deaths`)
		})
		return heal
	}
	n := 20
	for step, where := range map[string][2]string{
		"measured": {"NEW.state = 'measured'", "audio_uploads"}, "stored as files": {"NEW.is_current", "audio_files"},
		"the old ones step back": {"NOT NEW.is_current", "audio_files"}, "accepted": {"NEW.state = 'accepted'", "audio_uploads"}, "written down": {"NEW.action = 'audio_upload.accept'", "audit_log"},
	} {
		logged := s.a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'audio_upload.accept'`)
		heal := bad(where[0], where[1])
		zip := [][]byte{tone(t, n), tone(t, n+1), tone(t, n+2)}
		n += 3
		s.ended(send(zips, zipped(t, of112, zip...)), "accepted")
		if died := s.a.Count(`SELECT last_value FROM deaths`); died < 2 {
			t.Errorf("%s: this proves nothing, %d writes were tried", step, died)
		}
		heal()
		one()
		if got, want := places(s.surah(voice, 112, ""))[1:], []string{place(1, 1, zip[0]), place(2, 2, zip[1]), place(3, 4, zip[2])}; !slices.Equal(got, want) {
			t.Errorf("%s: %v, want %v", step, got, want)
		}
		if n := s.a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'audio_upload.accept'`) - logged; n != 1 {
			t.Errorf("%s: written down %d times", step, n)
		}
	}

	// It dies after everything was written, and before its job says so: the job comes again.
	files2 := s.a.Count(`SELECT COUNT(*) FROM audio_files`)
	s.a.Exec(`UPDATE river_job SET state = 'available', finalized_at = NULL, attempt = 0 WHERE kind = 'audio_measure' AND state = 'completed'`)
	eventually(t, "all jobs ran again", func() bool {
		return s.a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'audio_measure' AND state <> 'completed'`) == 0
	})
	if n := s.a.Count(`SELECT COUNT(*) FROM audio_files`); n != files2 {
		t.Errorf("%d files became %d", files2, n)
	}
	one()

	// It is stopped in the middle of its work, while another holds the Source.
	hold, err := s.a.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	held := send(at, tone(t, 3))
	s.a.StopWorker()
	held2 := send(at, tone(t, 4))
	if _, err := hold.Exec(t.Context(), `SELECT FROM sources WHERE id = $1 FOR UPDATE`, s.source); err != nil {
		t.Fatal(err)
	}
	s.a.StartWorker()
	eventually(t, "it waits for the Source", func() bool { return s.a.Count(`SELECT COUNT(*) FROM pg_locks WHERE NOT granted`) > 0 })
	s.a.StopWorker()
	if err := hold.Rollback(t.Context()); err != nil {
		t.Fatal(err)
	}
	if u := s.uploads(held2)[0]; u["state"] != "waiting" {
		t.Errorf("%v", u)
	}
	s.a.StartWorker()
	s.ended(held, "accepted")
	s.ended(held2, "accepted")
	if got := current(); got != place(1, 1, tone(t, 4)) {
		t.Errorf("%s", got)
	}

	// From before its file is stored until it is written down, an upload holds the Source: a purge
	// could otherwise look for files before this one is there.
	s.a.Exec(`CREATE FUNCTION linger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(1); RETURN NEW; END $$`)
	s.a.Exec(`CREATE TRIGGER linger BEFORE UPDATE ON audio_uploads FOR EACH ROW WHEN (NEW.state = 'waiting') EXECUTE FUNCTION linger()`)
	arrives := make(chan int)
	go func() {
		one := s.a.Browser()
		one.ActAs(s.Browser)
		status, _ := one.DoUpload(at, tone(t, 6))
		arrives <- status
	}()
	eventually(t, "its file is stored", func() bool {
		_, err := s.a.Files.Head(t.Context(), storage.Private, "audio/"+voice+"/"+shaOf(tone(t, 6))+".mp3")
		return err == nil
	})
	if _, err := s.a.Pool.Exec(t.Context(), `SELECT FROM sources WHERE id = $1 FOR UPDATE NOWAIT`, s.source); err == nil {
		t.Error("a file is stored while nothing holds the Source")
	}
	if status := <-arrives; status != 202 {
		t.Errorf("%d", status)
	}
	s.a.Exec(`DROP TRIGGER linger ON audio_uploads`)
	s.a.Exec(`DROP FUNCTION linger()`)

	// The Reciter is disabled after the first look, while the file comes in.
	if status, p := s.meanwhile(`UPDATE reciters SET state = 'disabled' WHERE id = $1`, voice, func(b *apptest.Browser) (int, fields) {
		return b.DoUpload(at, tone(t, 7))
	}); status != 409 || p["code"] != "wrong_state" {
		t.Errorf("disabled while a file came in: %d %v", status, p)
	}
	if n := s.a.Count(`SELECT COUNT(*) FROM audio_uploads WHERE sha256 = $1`, shaOf(tone(t, 7))); n != 0 {
		t.Error("a file of a disabled Reciter was taken")
	}
	s.Send(200, "POST", "/v1/admin/reciters/"+voice+"/enable", nil)

	// Somebody changes the Reciter between the two steps of an upload: it says so, and leaves nothing.
	s.a.Exec(`CREATE FUNCTION overtake() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
		UPDATE audio_uploads SET state = 'discarded', finished_at = NOW() WHERE state = 'storing'; RETURN NULL; END $$`)
	s.a.Exec(`CREATE TRIGGER overtake AFTER INSERT ON audio_uploads FOR EACH STATEMENT EXECUTE FUNCTION overtake()`)
	jobs := s.a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'audio_measure'`)
	s.refuses(409, "upload_overtaken", at, tone(t, 5))
	s.a.Exec(`DROP TRIGGER overtake ON audio_uploads`)
	s.a.Exec(`DROP FUNCTION overtake()`)
	key := "audio/" + voice + "/" + shaOf(tone(t, 5)) + ".mp3"
	if _, err := s.a.Files.Head(t.Context(), storage.Private, key); err == nil || s.a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'audio_measure'`) != jobs {
		t.Errorf("a file or a job of an upload that was given up: %v", err)
	}
}

// What is lost on the way is found again or given up, and files that nothing needs go.
func TestTidyingUpAudio(t *testing.T) {
	s := atStudio(t)
	read := stated(s.text("1.0.0", "2020-01-10", recited()))
	voice := s.reciter("a-voice", nil)
	at := func(n int) string { return audioAt(voice, 112, n, n, read) }
	key := func(file []byte) string { return "audio/" + voice + "/" + shaOf(file) + ".mp3" }
	there := func(file []byte) bool {
		_, err := s.a.Files.Head(t.Context(), storage.Private, key(file))
		return err == nil
	}
	put := func(key string, body []byte) {
		t.Helper()
		f, err := storage.Receive(bytes.NewReader(body), 1<<20)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = f.Close() }()
		if err := s.a.JobFiles.Put(t.Context(), storage.Private, key, f, storage.PutOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	remove := func(file []byte) {
		t.Helper()
		if err := s.a.JobFiles.Delete(t.Context(), storage.Private, key(file)); err != nil {
			t.Fatal(err)
		}
	}
	used, silent := tone(t, 1), mediatest.Tone{DB: -99, Args: untagged}.Bytes(t)
	s.takes(voice, 112, 1, 1, read, used)

	// A file that is lost or changed in the store is no recording, and somebody is told.
	s.a.StopWorker()
	spoiled := map[string]string{}
	for name, spoil := range map[string]func(file []byte){
		"lost":    remove,
		"changed": func(file []byte) { remove(file); put(key(file), tone(t, 9)) },
		"cut":     func(file []byte) { remove(file); put(key(file), file[:len(file)-1]) },
	} {
		file := tone(t, 30+len(name))
		spoiled[name] = s.Upload(202, at(2), file)["batch_id"].(string)
		spoil(file)
	}
	s.a.StartWorker()
	for name, batch := range spoiled {
		if u := s.ended(batch, "refused")[0]; u["problem_code"] != "measuring_failed" {
			t.Errorf("%s: %v", name, u)
		}
	}
	if got := places(s.surah(voice, 112, "")); got[2] != place(2, 2, nil) {
		t.Errorf("%v", got)
	}

	refuse := func(file []byte) any {
		t.Helper()
		return s.ended(s.Upload(202, at(2), file)["batch_id"].(string), "refused")[0]["id"]
	}
	refusedNow := refuse(silent)
	// Refused today, and one of them for the second time.
	lately, twice := mediatest.Tone{DB: -99, MS: 1500, Args: untagged}.Bytes(t), mediatest.Tone{DB: -99, MS: 1200, Args: untagged}.Bytes(t)
	today, before, after := refuse(lately), refuse(twice), refuse(twice)
	s.a.StopWorker()
	lost := s.Upload(202, at(1), tone(t, 2))["batch_id"].(string)
	s.a.Exec(`DELETE FROM river_job WHERE kind = 'audio_measure'`)
	queued := s.Upload(202, at(1), tone(t, 3))["batch_id"].(string)
	for why, measures := range map[string]string{
		"nothing": `'{}'`, "half of them": `(SELECT measures - 'loudness_lufs' || jsonb_build_object('sha256', w.sha256, 'bytes', w.bytes) FROM audio_uploads WHERE state = 'accepted' LIMIT 1)`,
		"those of another file": `(SELECT measures FROM audio_uploads WHERE state = 'accepted' LIMIT 1)`, "no length": `(SELECT measures || jsonb_build_object('sha256', w.sha256, 'bytes', w.bytes, 'duration_ms', 0) FROM audio_uploads WHERE state = 'accepted' LIMIT 1)`,
	} {
		s.fails("measured by hand: "+why, `UPDATE audio_uploads w SET state = 'measured', measures = `+measures+` WHERE batch_id = $1`, queued)
	}
	// The API ended while it stored these: a row, and for one of them the file as well.
	insert := func(file []byte) string {
		id := uuid.NewString()
		s.a.Exec(`INSERT INTO audio_uploads (id, batch_id, reciter_id, surah_id, ayah_from, ayah_to, object_key, bytes, sha256, text_version_id, evidence, evidence_note, text_sha256)
			SELECT $1, gen_random_uuid(), reciter_id, surah_id, ayah_from, ayah_to, $2, $3, $4, text_version_id, evidence, evidence_note, text_sha256 FROM audio_files WHERE is_current AND reciter_id = $5`,
			id, key(file), len(file), shaOf(file), voice)
		return id
	}
	abandoned, again, young := insert(tone(t, 4)), insert(used), insert(tone(t, 5))
	put(key(tone(t, 4)), tone(t, 4))
	put(key(tone(t, 5)), tone(t, 5))

	// One file is there and two wait. Three more never came, and nobody is asked about those.
	if p := s.Send(409, "PATCH", "/v1/admin/reciters/"+voice, fields{"reads_added": true}); p["errors"].([]any)[0].(fields)["message"] != "3" {
		t.Errorf("%v", p)
	}

	var svc *recitation.Service
	stop := s.a.Process(fx.Populate(&svc))
	tidy := func() {
		t.Helper()
		if err := svc.TidyUp(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	state := func(id any) string {
		var v string
		if err := s.a.Pool.QueryRow(t.Context(), `SELECT state || CASE WHEN let_go_at IS NULL THEN '' ELSE ', let go' END FROM audio_uploads WHERE id = $1`, id).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	jobs := func() int {
		return s.a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'audio_measure' AND state = 'available'`)
	}
	tidy() // nothing is old enough
	if jobs() != 1 || state(abandoned) != "storing" || state(refusedNow) != "refused" || !there(silent) {
		t.Errorf("%d jobs, %s, %s, %v", jobs(), state(abandoned), state(refusedNow), there(silent))
	}
	older := func(what string, hours int, ids ...any) {
		withoutTriggers(t, s.a, `UPDATE audio_uploads SET `+what+` = NOW() - make_interval(hours => $1) WHERE id = ANY ($2::UUID[]) OR batch_id = ANY ($2::UUID[])`, hours, ids)
	}
	older("created_at", 2, lost, queued)
	tidy()
	tidy()
	if jobs() != 2 {
		t.Errorf("%d jobs: one was lost, and one waits in the queue", jobs())
	}
	older("created_at", 2, abandoned, again)
	tidy()
	if state(abandoned) != "discarded" || state(again) != "discarded" || state(young) != "storing" || !there(tone(t, 4)) {
		t.Errorf("%s, %s, %s", state(abandoned), state(again), state(young))
	}
	older("finished_at", 25, abandoned, again, refusedNow, before)

	// While somebody else holds the Source nothing is deleted: the same file may just be coming in.
	hold, err := s.a.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = hold.Rollback(context.WithoutCancel(t.Context())) }() // or a failure would wait for it for good
	if _, err := hold.Exec(t.Context(), `SELECT FROM sources WHERE id = $1 FOR UPDATE`, s.source); err != nil {
		t.Fatal(err)
	}
	tidied := make(chan error, 1)
	go func() { tidied <- svc.TidyUp(t.Context()) }()
	eventually(t, "it waits for the Source", func() bool { return s.a.Count(`SELECT COUNT(*) FROM pg_locks WHERE NOT granted`) > 0 })
	if !there(silent) || !there(tone(t, 4)) {
		t.Error("files are deleted while nothing holds the Source")
	}
	if err := hold.Rollback(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := <-tidied; err != nil {
		t.Fatal(err)
	}
	tidy()
	if state(abandoned) != "discarded, let go" || state(again) != "discarded, let go" || state(refusedNow) != "refused, let go" {
		t.Errorf("%s, %s, %s", state(abandoned), state(again), state(refusedNow))
	}
	if state(today) != "refused" || state(before) != "refused, let go" || state(after) != "refused" || !there(lately) || !there(twice) {
		t.Errorf("what was refused today: %s, %s, %s", state(today), state(before), state(after))
	}
	if there(tone(t, 4)) || there(silent) {
		t.Error("files that nothing needs are still there")
	}
	if !there(used) || !there(tone(t, 5)) || !there(tone(t, 2)) || !there(tone(t, 3)) {
		t.Error("a file that is needed is gone")
	}
	// A sample of the raw takes that no confirmation named goes after a day.
	ours := s.reciter("ours", fields{"commissioned": true})
	sample := func(n byte) (string, []byte) {
		wav := append([]byte("RIFF\x24\x00\x00\x00WAVEfmt "), bytes.Repeat([]byte{n}, 40)...)
		return s.Upload(201, "/v1/admin/reciters/"+ours+"/raw-takes", wav)["take"].(string), wav
	}
	named, _ := sample(1)
	unnamed, _ := sample(2)
	doc := s.Upload(201, "/v1/admin/sources/"+s.source+"/permission-documents", letter)["document"]
	s.Send(201, "POST", "/v1/admin/reciters/"+ours+"/voice-confirmations", fields{
		"confirmed_by": "Voice of ours", "confirmed_on": inDays(-3), "document": doc, "document_name": "Statement.pdf", "takes": []string{named},
	})
	kept := func(take string) bool {
		_, err := s.a.Files.Head(t.Context(), storage.Private, catalog.RawTakes(uuid.MustParse(ours))+take)
		return err == nil
	}
	if tidy(); !kept(named) || !kept(unnamed) {
		t.Error("a sample went on the day it came")
	}
	if err := svc.LetTakesGo(t.Context(), uuid.MustParse(ours), time.Now().Add(time.Minute)); err != nil || !kept(named) || kept(unnamed) {
		t.Errorf("after a day: %v, the one that is named is there: %v, the other one: %v", err, kept(named), kept(unnamed))
	}

	stop()
	s.a.Exec(`DELETE FROM river_leader`)
	s.a.Process(queue.Worker) // a worker as it is, which measures what was found, and tidies up by itself
	s.ended(lost, "accepted")
	s.ended(queued, "accepted")
	eventually(t, "the job of the hour", func() bool {
		return s.a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'audio_tidy' AND state = 'completed'`) == 1
	})
	if got := places(s.surah(voice, 112, "")); got[1] != place(1, 1, tone(t, 3)) {
		t.Errorf("%v", got)
	}
}

func TestWithoutTheStoreAudioWaits(t *testing.T) {
	a := apptest.Start(t) // without storagetest.Env
	b := a.SignUp(admin, password)
	a.Grant(admin, "Everything", append(slices.Clone(catalogPermissions), recitationPermissions...)...)
	ingested(t, a)
	s := studio{b, t, a, approvedSource(b, "example-press"), ""}
	reciter := s.arabic("a-reciter", nil)
	s.refuses(503, "files_unavailable", audioAt(reciter, 108, 1, 1, nil), tone(t, 1))
	if n := a.Count(`SELECT COUNT(*) FROM audio_uploads WHERE state = 'discarded'`); n != 1 || b.Header.Get("Retry-After") == "" {
		t.Errorf("%v", a.Rows(`SELECT state FROM audio_uploads`))
	}
	if n := a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'audio_measure'`) + a.Count(`SELECT COUNT(*) FROM audit_log WHERE action LIKE 'audio%'`); n != 0 {
		t.Errorf("%d jobs and rows of an upload that failed", n)
	}
}

// SRC-19: with its Source go the recordings, also those that somebody else made of its Edition.
func TestPurgingTakesTheRecordings(t *testing.T) {
	s := atStudio(t)
	v1 := s.text("1.0.0", "2020-01-10", recited())
	other := approvedSource(s.Browser, "other-press")
	mine, theirs, apart := s.reciter("mine", fields{"commissioned": true}), s.reciter("theirs", fields{"source_id": other}), s.arabic("apart", fields{"source_id": other})
	good := [][]byte{tone(t, 1), tone(t, 2), tone(t, 3)}
	for _, r := range []string{mine, theirs} {
		s.ended(s.Upload(202, zipAt(r, 112, stated(v1)), zipped(t, of112, good...))["batch_id"].(string), "accepted")
	}
	s.takes(mine, 112, 1, 1, stated(v1), mediatest.Tone{MS: 1000, DB: 3, Args: untagged}.Bytes(t))
	s.takes(apart, 108, 1, 1, nil, tone(t, 1))
	s.Send(201, "POST", "/v1/admin/reciters/"+mine+"/listening-checks", fields{"surah": 112, "text_version_id": v1, "files_sha256": s.surah(mine, 112, "")["files_sha256"],
		"listened_by": "Maryam", "is_not_the_narrator": true, "listened_to_all": true})
	confirm := func(reciter, source string, takes ...any) string {
		by := s.Send(200, "GET", "/v1/admin/reciters/"+reciter, nil)["name"]
		return s.Send(201, "POST", "/v1/admin/reciters/"+reciter+"/voice-confirmations", fields{"confirmed_by": by, "confirmed_on": inDays(-1), "document_name": "x.pdf", "takes": takes,
			"document": s.Upload(201, "/v1/admin/sources/"+source+"/permission-documents", letter)["document"]})["id"].(string)
	}
	ours := confirm(mine, s.source, s.Upload(201, "/v1/admin/reciters/"+mine+"/raw-takes", good[0])["take"])
	confirm(theirs, other)
	kept := confirm(apart, other)
	scoped := permit(s.Browser, s.source, fields{"uses": []string{"audio_hosting"}, "whole_source": false, "reciter_ids": []string{mine}, "valid_from": inDays(-9)})
	if fmt.Sprint(scoped["reciter_ids"]) != "["+mine+"]" {
		t.Errorf("%v", scoped)
	}
	s.Refused(422, "validation_failed", "POST", "/v1/admin/sources/"+s.source+"/permission-records", permission(s.Browser, s.source, fields{"whole_source": false, "uses": []string{"audio_hosting"}, "reciter_ids": []string{theirs}}))
	block := s.Send(201, "POST", "/v1/admin/country-blocks", fields{"reciter_id": theirs, "country": "FR", "reason": "r"})
	if block["reciter_id"] != theirs || block["edition_id"] != nil {
		t.Errorf("%v", block)
	}
	if n := len(listOf(s.Browser, "/v1/admin/country-blocks?reciter_id="+theirs)) + len(listOf(s.Browser, "/v1/admin/permission-records?reciter_id="+mine)); n != 1+2 { // with the one for the whole Source
		t.Errorf("%d found by their Reciter", n)
	}
	s.fails("without a purge", `DELETE FROM listening_checks WHERE reciter_id = $1`, mine)
	published(s.a, s.Browser, v1)
	s.Send(200, "POST", "/v1/admin/editions/"+s.edition+"/publish", nil)
	permit(s.Browser, s.source, fields{"uses": []string{"recording", "storage"}})
	s.clears(mine, v1, 112)
	s.Send(201, "POST", "/v1/admin/reciters/"+mine+"/audio-checks", fields{"surah": 112, "text_version_id": v1, "files_sha256": s.surah(mine, 112, "")["files_sha256"], "bismillah": "separate"})
	s.publishes(mine, v1, 112)
	s.fails("without a purge", `DELETE FROM audio_checks WHERE reciter_id = $1`, mine)

	at := "/v1/admin/sources/" + s.source
	s.Send(200, "POST", at+"/withdraw", fields{"reason": "They declined."})
	show := s.Send(200, "GET", at+"/purge", nil)
	if fmt.Sprint(show["tables"].([]any)[:7]) != "[map[effect:deleted rows:1 table:reciter_surahs] map[effect:deleted rows:1 table:audio_checks] map[effect:deleted rows:3 table:audio_clearings] map[effect:deleted rows:3 table:audio_openings] map[effect:deleted rows:1 table:listening_checks] map[effect:deleted rows:7 table:audio_files] map[effect:deleted rows:7 table:audio_uploads]]" || show["files"].(float64) != 1+4+3+1 {
		t.Errorf("what would go: %v", show)
	}
	for _, more := range []string{"rows:2 table:reciters", "rows:2 table:voice_confirmations"} {
		if !strings.Contains(fmt.Sprint(show["tables"]), more) {
			t.Errorf("%s: %v", more, show["tables"])
		}
	}
	s.a.StopWorker()
	s.Send(200, "POST", at+"/approve", fields{"criteria": met, "reason": "r"})
	waits := s.Upload(202, audioAt(mine, 112, 1, 1, stated(v1)), tone(t, 5))["batch_id"].(string)
	s.Send(200, "POST", at+"/withdraw", fields{"reason": "They declined."})
	s.Send(200, "POST", at+"/purge", fields{"slug": "example-press"})
	if rows := s.uploads(waits); len(rows) != 0 {
		t.Errorf("%v", rows)
	}
	for _, r := range []string{mine, theirs} {
		p := s.Upload(409, audioAt(r, 112, 1, 1, stated(v1)), good[0])
		if p["code"] != "wrong_state" && p["code"] != "source_purged" {
			t.Errorf("%v", p)
		}
		s.Refused(409, "source_purged", "POST", "/v1/admin/reciters/"+r+"/enable", nil)
	}
	s.Refused(409, "source_purged", "POST", "/v1/admin/reciters", fields{"slug": "new", "name": "N", "language_id": idOfLanguage(s.Browser, "fr"), "source_id": other, "edition_id": s.edition,
		"kind": "hosted", "commissioned": false, "reads_added": false, "reads_notes": false, "reads_bismillah": false})
	s.a.StartWorker()
	eventually(t, "the job that comes late ends", func() bool {
		return s.a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'audio_measure' AND state = 'cancelled'`) == 1
	})
	eventually(t, "the purge is finished", func() bool { return s.Send(200, "GET", at, nil)["purged_at"] != nil })
	files := func(folder string) (n int) {
		for _, err := range s.a.JobFiles.List(t.Context(), storage.Private, folder) {
			if err != nil {
				t.Fatal(err)
			}
			n++
		}
		return n
	}
	for _, r := range []string{mine, theirs} {
		id := uuid.MustParse(r)
		if n := files(catalog.AudioFiles(id)) + files(catalog.RawTakes(id)); n != 0 {
			t.Errorf("%d files of %s are left", n, r)
		}
		if one := s.Send(200, "GET", "/v1/admin/reciters/"+r, nil); one["state"] != "disabled" || one["is_confirmed"] != false {
			t.Errorf("%v", one)
		}
	}
	if e := s.Send(200, "GET", "/v1/admin/voice-confirmations/"+ours+"/evidence", nil); len(e["takes"].([]any)) != 0 || !bytes.Equal(bytesAt(t, e["document"].(fields)["url"]), letter) {
		t.Errorf("the letter stays, the raw takes go: %v", e)
	}
	if files(catalog.AudioFiles(uuid.MustParse(apart))) != 1 || places(s.surah(apart, 108, ""))[1] != place(1, 1, tone(t, 1)) || s.Send(200, "GET", "/v1/admin/reciters/"+apart, nil)["is_confirmed"] != true {
		t.Error("a Reciter who has nothing to do with it lost something")
	}
	if l := listOf(s.Browser, "/v1/admin/reciters/"+apart+"/voice-confirmations"); len(l) != 1 || l[0]["id"] != kept || l[0]["withdrawn_at"] != nil {
		t.Errorf("%v", l)
	}
}

// Every operation of the recitations that writes is listed here, and each has to tell
// Withdrawals and the audit log, once, in its own transaction.
func TestEveryChangeOfARecitationIsToldAndLogged(t *testing.T) {
	var told atomic.Int32
	var fails atomic.Bool
	s := atStudio(t, fx.Decorate(func() catalog.Withdrawals { return spy{&told, &fails} }))
	rows := recited()
	v1 := s.text("1.0.0", "2020-01-10", rows)
	voice := s.reciter("a-voice", nil)
	good := [][]byte{tone(t, 1), tone(t, 2), mediatest.Tone{MS: 1000, DB: 3, Args: untagged}.Bytes(t)}
	s.ended(s.Upload(202, zipAt(voice, 112, stated(v1)), zipped(t, of112, good...))["batch_id"].(string), "accepted")
	loud := s.findings(voice, v1, 112)[0]["file_id"].(string)
	s.Send(200, "GET", "/v1/admin/audio-files/"+loud+"/address", nil)
	permit(s.Browser, s.source, fields{"uses": []string{"audio_hosting", "storage"}})
	published(s.a, s.Browser, v1)
	s.Send(200, "POST", "/v1/admin/editions/"+s.edition+"/publish", nil)
	s.confirms(voice)
	doc := s.Upload(201, "/v1/admin/sources/"+s.source+"/permission-documents", letter)["document"]
	voices, checks := "/reciters/"+voice+"/voice-confirmations", "/reciters/"+voice+"/listening-checks"
	confirmation := fields{"confirmed_by": "Yusuf", "confirmed_on": inDays(-1), "document_name": "x.pdf", "document": doc}
	heard := fields{"surah": 112, "text_version_id": v1, "files_sha256": s.surah(voice, 112, "")["files_sha256"], "listened_by": "Maryam", "is_not_the_narrator": true, "listened_to_all": true}
	confirmed := s.Send(201, "POST", "/v1/admin"+voices, confirmation)["id"].(string)
	listened := s.Send(201, "POST", "/v1/admin"+checks, heard)["id"].(string)
	secret := "Balo zorvanik"
	noted := stated(v1)
	noted.Set("evidence_note", secret)

	s.a.StopWorker()
	steps := []struct {
		operation, action, path string
		body                    any
	}{
		{"create-reciter", "reciter.create", "/reciters", fields{"slug": "x", "name": "N", "language_id": idOfLanguage(s.Browser, "fr"), "source_id": s.source, "edition_id": s.edition,
			"kind": "hosted", "commissioned": false, "reads_added": false, "reads_notes": false, "reads_bismillah": false}},
		{"update-reciter", "reciter.update", "/reciters/" + voice, fields{"name": "Another"}},
		{"disable-reciter", "reciter.disable", "/reciters/" + voice + "/disable", nil},
		{"enable-reciter", "reciter.enable", "/reciters/" + voice + "/enable", nil},
		{"create-voice-confirmation", "voice_confirmation.create", voices, confirmation},
		{"withdraw-voice-confirmation", "voice_confirmation.withdraw", "/voice-confirmations/" + confirmed + "/withdraw", fields{"reason": "r"}},
		{"create-listening-check", "listening_check.create", checks, heard},
		{"withdraw-listening-check", "listening_check.withdraw", "/listening-checks/" + listened + "/withdraw", fields{"reason": "r"}},
		{"create-listening-check", "listening_check.create", checks, heard},
		{"clear-audio-finding", "audio_file.clear", "/audio-files/" + loud + "/clear", fields{"finding": "clipping", "reason": secret}},
		{"complete-audio-check", "audio_check.complete", "/reciters/" + voice + "/audio-checks", fields{"surah": 112, "text_version_id": v1, "files_sha256": heard["files_sha256"], "bismillah": "separate"}},
		{"publish-reciter-surah", "reciter.publish_surah", "/reciters/" + voice + "/offers", fields{"surah": 112, "text_version_id": v1}},
		{"publish-reciter", "reciter.publish", "/reciters/" + voice + "/publish", nil},
		{"withdraw-reciter", "reciter.withdraw", "/reciters/" + voice + "/withdraw", fields{"reason": "r"}},
		{"withdraw-reciter-surah", "reciter.withdraw_surah", "/reciters/" + voice + "/offers/withdraw", fields{"surah": 112, "reason": "r"}},
		{"show-reciter-in-demo", "reciter.demo", "/reciters/" + voice + "/demo", nil},
		{"upload-audio", "audio_upload.create", strings.TrimPrefix(audioAt(voice, 112, 1, 1, noted), "/v1/admin"), good[1]},
		{"upload-audio-zip", "audio_upload.create", strings.TrimPrefix(zipAt(voice, 112, noted), "/v1/admin"), zipped(t, of112, good...)},
	}
	listed := []string{"upload-raw-take"} // stores a file that belongs to nothing yet
	for _, step := range steps {
		listed = append(listed, step.operation)
	}
	doc2, err := program.OpenAPI()
	if err != nil {
		t.Fatal(err)
	}
	var d struct {
		Paths map[string]map[string]struct {
			OperationID string   `json:"operationId"`
			Tags        []string `json:"tags"`
		} `json:"paths"`
	}
	if err := json.Unmarshal(doc2, &d); err != nil {
		t.Fatal(err)
	}
	methods := map[string]string{}
	for _, ops := range d.Paths {
		for method, op := range ops {
			if method != "get" && slices.Contains(op.Tags, "recitation") {
				methods[op.OperationID] = strings.ToUpper(method)
				if !slices.Contains(listed, op.OperationID) {
					t.Errorf("%s changes something and is not listed here", op.OperationID)
				}
			}
		}
	}
	do := func(operation, path string, body any) (int, fields) {
		if file, ok := body.([]byte); ok {
			return s.DoUpload(path, file)
		}
		return s.Do(methods[operation], path, body)
	}
	// Rows of an upload that failed stay, as discarded: they say that nothing of it is there.
	everything := `SELECT md5(COALESCE(string_agg(t, ''), '')) FROM (
		SELECT x::TEXT AS t FROM reciters x UNION ALL SELECT x::TEXT FROM voice_confirmations x UNION ALL SELECT x::TEXT FROM listening_checks x UNION ALL SELECT x::TEXT FROM audio_files x
		UNION ALL SELECT x::TEXT FROM reciter_surahs x UNION ALL SELECT x::TEXT FROM audio_checks x UNION ALL SELECT x::TEXT FROM audio_clearings x
		UNION ALL SELECT x::TEXT FROM audio_uploads x WHERE state <> 'discarded' UNION ALL SELECT x::TEXT FROM audit_log x UNION ALL SELECT 'job' FROM river_job WHERE kind = 'audio_measure' ORDER BY 1) y`
	for _, step := range steps {
		before := s.a.Rows(everything)[0][0]
		fails.Store(true)
		if status, p := do(step.operation, "/v1/admin"+step.path, step.body); status != 500 {
			t.Errorf("%s: %d %v, though Withdrawals failed", step.operation, status, p)
		}
		if s.a.Rows(everything)[0][0] != before {
			t.Errorf("%s left something behind", step.operation)
		}
		fails.Store(false)
		logged := s.a.Count(`SELECT COUNT(*) FROM audit_log`)
		told.Store(0)
		if status, p := do(step.operation, "/v1/admin"+step.path, step.body); status >= 300 {
			t.Fatalf("%s: %d %v", step.operation, status, p)
		}
		if told.Load() != 1 {
			t.Errorf("%s told Withdrawals %d times", step.operation, told.Load())
		}
		if n := s.a.Count(`SELECT COUNT(*) FROM audit_log`) - logged; n != 1 {
			t.Errorf("%s wrote %d rows into the audit log", step.operation, n)
		}
		if n := s.a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = $1 AND actor_user_id IS NOT NULL AND subject_id IS NOT NULL
			AND subject_type = split_part($1, '.', 1) AND changes <> '{}' AND created_at = (SELECT MAX(created_at) FROM audit_log)`, step.action); n != 1 {
			t.Errorf("%s did not log %s", step.operation, step.action)
		}
	}
	// The worker is told, too, once for a whole zip, and the log says what the system did.
	told.Store(0)
	s.a.StartWorker()
	eventually(t, "all is measured", func() bool {
		return s.a.Count(`SELECT COUNT(*) FROM audio_uploads WHERE state IN ('waiting', 'measured')`) == 0
	})
	if n := s.a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'audio_upload.accept' AND actor_kind = 'system'`); n != 3 || told.Load() != 2 {
		t.Errorf("%d rows in the log, told %d times", n, told.Load())
	}
	told.Store(0)
	logged := s.a.Count(`SELECT COUNT(*) FROM audit_log`)
	s.Send(200, "PATCH", "/v1/admin/reciters/"+voice, fields{"name": "Another", "reads_added": false})
	if told.Load() != 0 || s.a.Count(`SELECT COUNT(*) FROM audit_log`) != logged {
		t.Error("a change that is none was logged")
	}
	if n := s.a.Count(`SELECT COUNT(*) FROM audit_log WHERE changes::TEXT ILIKE '%zorvanik%'`); n != 0 {
		t.Errorf("what may be words of the text stands in %d rows of the log, which outlives a purge", n)
	}
	for _, row := range rows[:7] {
		if n := s.a.Count(`SELECT COUNT(*) FROM audit_log WHERE changes::TEXT LIKE '%' || $1 || '%'`, row.Text); n != 0 {
			t.Errorf("a word of the text stands in the log")
		}
	}
}
