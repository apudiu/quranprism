//go:build integration

package app_test

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/recitation"
	"github.com/apudiu/quranprism/api/internal/platform/media/mediatest"
)

// missing are the names of what stands between a Surah and the listeners, in their order.
func missing(of any) []string {
	out := []string{}
	for _, m := range of.([]any) {
		out = append(out, m.(fields)["what"].(string))
	}
	return out
}

func places422(p fields) []string { // in the order of the answer
	out := []string{}
	list, _ := p["errors"].([]any)
	for _, e := range list {
		out = append(out, e.(fields)["location"].(string))
	}
	return out
}

func ofText(version string) string {
	if version == "" {
		return ""
	}
	return "&text_version_id=" + version
}

func bodyOf(version string, more fields) fields {
	if version != "" {
		more["text_version_id"] = version
	}
	return more
}

func (s studio) offer(reciter string, surah int) fields {
	s.t.Helper()
	return s.Send(200, "GET", fmt.Sprintf("/v1/admin/reciters/%s/offers/%d", reciter, surah), nil)
}

func (s studio) isOffered(reciter string, surah int) bool {
	s.t.Helper()
	is := s.a.Count(`SELECT COUNT(*) FROM offered_recitation WHERE reciter_id = $1 AND surah_id = $2`, reciter, surah) == 1
	if says := s.offer(reciter, surah)["is_offered"]; says != is {
		s.t.Errorf("staff are told that it is offered: %v, and it is %v", says, is)
	}
	return is
}

func (s studio) findings(reciter, version string, surah int) []fields {
	s.t.Helper()
	return listOf(s.Browser, fmt.Sprintf("/v1/admin/reciters/%s/audio-findings?surah=%d%s", reciter, surah, ofText(version)))
}

// clears opens each file with an open finding, and says why it may stay.
func (s studio) clears(reciter, version string, surah int) {
	s.t.Helper()
	for _, f := range s.findings(reciter, version, surah) {
		if f["is_cleared"] == true {
			continue
		}
		at := "/v1/admin/audio-files/" + f["file_id"].(string)
		s.Send(200, "GET", at+"/address", nil)
		if f["finding"] == "cover" {
			s.Send(200, "GET", at+"/cover", nil)
		}
		s.Send(200, "POST", at+"/clear", fields{"finding": f["finding"], "same_bytes_as": f["same_bytes_as"], "reason": "I listened."})
	}
}

// checked goes the whole way of the audio check for one Surah.
func (s studio) checked(reciter, version string, surah int) fields {
	s.t.Helper()
	s.clears(reciter, version, surah)
	files := s.surah(reciter, surah, version)["files_sha256"]
	s.Send(201, "POST", "/v1/admin/reciters/"+reciter+"/listening-checks", bodyOf(version, fields{
		"surah": surah, "files_sha256": files, "listened_by": "Yusuf Example", "is_not_the_narrator": true, "listened_to_all": true,
	}))
	return s.Send(201, "POST", "/v1/admin/reciters/"+reciter+"/audio-checks", bodyOf(version, fields{"surah": surah, "files_sha256": files, "bismillah": "separate"}))
}

func (s studio) publishes(reciter, version string, surah int) fields {
	s.t.Helper()
	return s.Send(200, "POST", "/v1/admin/reciters/"+reciter+"/offers", bodyOf(version, fields{"surah": surah}))
}

func (s studio) confirms(reciter string) string {
	s.t.Helper()
	of := s.Send(200, "GET", "/v1/admin/reciters/"+reciter, nil)
	doc := s.Upload(201, "/v1/admin/sources/"+of["source_id"].(string)+"/permission-documents", letter)["document"]
	return s.Send(201, "POST", "/v1/admin/reciters/"+reciter+"/voice-confirmations", fields{
		"confirmed_by": "Omar of the press", "confirmed_on": inDays(-3), "document": doc, "document_name": "Letter.pdf"})["id"].(string)
}

func (s studio) hears(reciter, version string, surah int, files ...[]byte) {
	s.t.Helper()
	var names []string
	for _, p := range s.surah(reciter, surah, version)["passages"].([]any) {
		p := p.(fields)
		switch p["ayah_from"] {
		case 0.0:
		case p["ayah_to"]:
			names = append(names, fmt.Sprintf("%03v.mp3", p["ayah_from"]))
		default:
			names = append(names, fmt.Sprintf("%03v-%03v.mp3", p["ayah_from"], p["ayah_to"]))
		}
	}
	read := stated(version)
	if version == "" {
		read = url.Values{}
	}
	s.ended(s.Upload(202, zipAt(reciter, surah, read), zipped(s.t, names, files...))["batch_id"].(string), "accepted")
}

// From the first file to the listeners: nothing is offered before the last obstacle is gone,
// and each answer names all that are left.
func TestASurahFromItsFilesToTheListeners(t *testing.T) {
	s := atStudio(t)
	v1 := s.text("1.0.0", "2020-01-10", recited())
	fr := s.reciter("a-voice", nil)
	at := "/v1/admin/reciters/" + fr
	want := func(left ...string) {
		t.Helper()
		if got := missing(s.offer(fr, 112)["missing"]); !slices.Equal(got, append(left, "surah.published", "reciter.published")) {
			t.Errorf("missing: %v\nwant     %v", got, left)
		}
		p := s.Send(422, "POST", at+"/offers", fields{"surah": 112, "text_version_id": v1})
		if got := places422(p); !slices.Equal(got, left) {
			t.Errorf("refused for %v\nwant        %v", got, left)
		}
		if s.isOffered(fr, 112) {
			t.Error("it is offered")
		}
	}
	rights := []string{"permission.audio_hosting", "permission.storage", "voice.confirmation"}
	want(append(rights, "text.published", "edition.published", "audio.coverage", "audio.listening", "audio.check")...)
	s.takes(fr, 112, 1, 1, stated(v1), tone(t, 1))
	p := s.Send(422, "POST", at+"/offers", fields{"surah": 112, "text_version_id": v1})
	if !strings.Contains(fmt.Sprint(p["errors"]), "no file for 112:2, 112:3-4") && !strings.Contains(fmt.Sprint(p["errors"]), "no file for 2, 3-4") {
		t.Errorf("%v", p["errors"])
	}
	if got := fmt.Sprint(s.offer(fr, 112)["without_file"]); got != "[map[from:2 to:2] map[from:3 to:4]]" {
		t.Error(got)
	}
	// 108:2 has only added words, which this voice leaves out (S88).
	if one := s.offer(fr, 108); fmt.Sprint(one["never_read"]) != "[map[from:2 to:2]]" {
		t.Errorf("%v", one)
	}
	if p := s.Send(422, "POST", at+"/offers", fields{"surah": 108, "text_version_id": v1}); !strings.Contains(fmt.Sprint(p["errors"]), "only added words") {
		t.Errorf("%v", p["errors"])
	}

	// All files, of which one is clipped. Nobody clears what they have not opened.
	loud := mediatest.Tone{MS: 1000, Hz: 300, DB: 3, Args: untagged}.Bytes(t)
	s.hears(fr, v1, 112, tone(t, 1), loud, tone(t, 3))
	filesOfNothing(s, fr, v1)
	want(append(rights, "text.published", "edition.published", "audio.findings", "audio.listening", "audio.check")...)
	found := s.findings(fr, v1, 112)
	if len(found) != 1 || found[0]["finding"] != "clipping" || found[0]["ayah_from"] != 2.0 || found[0]["is_cleared"] != false {
		t.Fatalf("%v", found)
	}
	file := "/v1/admin/audio-files/" + found[0]["file_id"].(string)
	files := s.surah(fr, 112, v1)["files_sha256"]
	check := fields{"surah": 112, "text_version_id": v1, "files_sha256": files, "bismillah": "inside_first_ayah"}
	heard := fields{"surah": 112, "text_version_id": v1, "files_sha256": files, "listened_by": "Yusuf Example", "is_not_the_narrator": true, "listened_to_all": true}
	s.Send(201, "POST", at+"/listening-checks", heard)
	s.Refused(409, "findings_open", "POST", at+"/audio-checks", check)
	s.fails("an audio check with an open finding", `INSERT INTO audio_checks (reciter_id, surah_id, text_version_id, files_sha256, listening_check_id, bismillah)
		SELECT reciter_id, surah_id, text_version_id, files_sha256, id, 'separate' FROM listening_checks WHERE reciter_id = $1`, fr)
	s.Refused(409, "not_opened", "POST", file+"/clear", fields{"finding": "clipping", "reason": "It is a drum."})
	s.Send(200, "GET", file+"/address", nil)
	s.Refused(409, "no_such_finding", "POST", file+"/clear", fields{"finding": "cover", "reason": "r"})
	s.Refused(409, "finding_changed", "POST", file+"/clear", fields{"finding": "clipping", "reason": "r", "same_bytes_as": []any{fields{"reciter_id": fr, "surah": 1, "ayah_from": 1, "ayah_to": 1}}})
	if one := s.Send(200, "POST", file+"/clear", fields{"finding": "clipping", "reason": "It is a drum."}); one["is_cleared"] != true || one["reason"] != "It is a drum." || one["cleared_by_name"] != "Amina" {
		t.Errorf("%v", one)
	}
	want(append(rights, "text.published", "edition.published", "audio.check")...)
	for _, bad := range []fields{{"bismillah": nil}, {"surah": 1}} {
		s.Refused(422, "bismillah_missing", "POST", at+"/audio-checks", with(check, bad))
	}
	s.Refused(409, "files_changed", "POST", at+"/audio-checks", with(check, fields{"files_sha256": strings.Repeat("0", 64)}))
	s.Refused(422, "read_from_missing", "POST", at+"/audio-checks", with(check, fields{"text_version_id": nil}))
	s.Send(201, "POST", at+"/audio-checks", check)
	want(append(rights, "text.published", "edition.published")...)

	// What the catalog has to say.
	permit(s.Browser, s.source, fields{"uses": []string{"storage"}})
	permit(s.Browser, s.source, fields{"uses": []string{"audio_hosting"}})
	voice := s.confirms(fr)
	want("text.published", "edition.published")
	published(s.a, s.Browser, v1)
	s.fails("a Reciter without a Surah", `UPDATE reciters SET state = 'published' WHERE id = $1`, fr)
	want("edition.published")
	s.Send(200, "POST", "/v1/admin/editions/"+s.edition+"/publish", nil)
	if p := s.Send(422, "POST", at+"/publish", nil); !slices.Equal(places422(p), []string{"reciter.surah"}) {
		t.Errorf("%v", p)
	}
	one := s.publishes(fr, v1, 112)
	if got := missing(one["missing"]); !slices.Equal(got, []string{"reciter.published"}) || one["state"] != "published" || one["bismillah"] != "inside_first_ayah" ||
		one["decided_by_name"] != "Amina" || one["text_version_id"] != v1 || one["files_sha256"] != files || s.isOffered(fr, 112) {
		t.Errorf("%v", one)
	}
	s.Refused(409, "wrong_state", "POST", at+"/offers", fields{"surah": 112, "text_version_id": v1})
	s.Refused(409, "reading_is_fixed", "PATCH", at, fields{"reads_added": true})
	if r := s.Send(200, "POST", at+"/publish", nil); r["state"] != "published" || r["reading_is_fixed"] != true {
		t.Errorf("%v", r)
	}
	if one = s.offer(fr, 112); len(missing(one["missing"])) != 0 || !s.isOffered(fr, 112) {
		t.Errorf("%v", one)
	}
	all := s.Send(200, "GET", at+"/offers", nil)
	if items := all["items"].([]any); len(items) != 114 || all["offered"] != 1.0 || fmt.Sprint(with(items[111].(fields), nil)) != fmt.Sprint(one) || len(all["blocked_in"].([]any)) != 0 {
		t.Errorf("%v", all)
	}

	// Another file: gone at once, and only that file and the listening are new.
	quietly := func(what string) {
		t.Helper()
		if s.isOffered(fr, 112) || s.offer(fr, 112)["state"] != "withdrawn" || s.offer(fr, 112)["reason"] == "" || s.offer(fr, 112)["decided_by_name"] != nil {
			t.Errorf("%s: %v", what, s.offer(fr, 112))
		}
	}
	s.takes(fr, 112, 3, 4, stated(v1), tone(t, 7))
	quietly("another file")
	if n := s.a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'audio_upload.accept' AND changes -> 'surahs_withdrawn' = '[112]'`); n != 1 {
		t.Errorf("%d rows in the audit log", n)
	}
	if p := s.Send(422, "POST", at+"/offers", fields{"surah": 112, "text_version_id": v1}); !slices.Equal(places422(p), []string{"audio.listening", "audio.check"}) || p["code"] != "audio_check_missing" {
		t.Errorf("%v", p)
	}
	again := func() {
		t.Helper()
		s.checked(fr, v1, 112)
		if one := s.publishes(fr, v1, 112); one["bismillah"] != "separate" || one["reason"] != "" || !s.isOffered(fr, 112) {
			t.Errorf("%v", one)
		}
	}
	again()

	// A Bismillah of its own is a part of what is heard, too.
	s.takes(fr, 112, 0, 0, stated(v1), tone(t, 9))
	quietly("a Bismillah")
	again()

	// The listening is withdrawn, and then the one who listened signs for the voice.
	listened := listOf(s.Browser, at+"/listening-checks")
	s.Send(200, "POST", "/v1/admin/listening-checks/"+listened[0]["id"].(string)+"/withdraw", fields{"reason": "Not to the end."})
	quietly("the listening is withdrawn")
	again()
	doc := s.Upload(201, "/v1/admin/sources/"+s.source+"/permission-documents", letter)["document"]
	s.Send(201, "POST", at+"/voice-confirmations", fields{"confirmed_by": "Yusuf Example", "confirmed_on": inDays(-3), "document": doc, "document_name": "Letter.pdf"})
	quietly("the listener is the narrator")
	for _, c := range listOf(s.Browser, at+"/voice-confirmations") {
		if c["confirmed_by"] == "Yusuf Example" {
			s.Send(200, "POST", "/v1/admin/voice-confirmations/"+c["id"].(string)+"/withdraw", fields{"reason": "A mistake."})
		}
	}
	again()
	s.Send(200, "PATCH", at, fields{"name": "Yusuf Example"})
	quietly("the Reciter is called like the listener")
	s.Send(200, "PATCH", at, fields{"name": "A voice"})
	again()

	// By hand, with a reason, and back through the same door.
	s.Refused(422, "validation_failed", "POST", at+"/offers/withdraw", fields{"surah": 112, "reason": ""})
	s.Refused(409, "wrong_state", "POST", at+"/offers/withdraw", fields{"surah": 1, "reason": "r"})
	if one := s.Send(200, "POST", at+"/offers/withdraw", fields{"surah": 112, "reason": "A cough."}); one["state"] != "withdrawn" || one["reason"] != "A cough." || one["decided_by_name"] != "Amina" || s.isOffered(fr, 112) {
		t.Errorf("%v", one)
	}
	s.Refused(409, "wrong_state", "POST", at+"/offers/withdraw", fields{"surah": 112, "reason": "r"})
	// The text, its Edition or the Source goes while somebody publishes. Whoever locks nothing in
	// common may both succeed, and then the view still knows it.
	for _, change := range [][3]string{
		{`UPDATE text_versions SET state = 'withdrawn', reason = 'r', decided_at = NOW() WHERE id = $1`, `UPDATE text_versions SET state = 'published' WHERE id = $1`, v1},
		{`UPDATE editions SET state = 'disabled' WHERE id = $1`, `UPDATE editions SET state = 'published' WHERE id = $1`, s.edition},
	} {
		tx, err := s.a.Pool.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(t.Context(), change[0], change[2]); err != nil {
			t.Fatal(err)
		}
		s.publishes(fr, v1, 112)
		if !s.isOffered(fr, 112) {
			t.Error("the change is not there yet")
		}
		if err := tx.Commit(t.Context()); err != nil {
			t.Fatal(err)
		}
		if s.isOffered(fr, 112) {
			t.Errorf("offered after %s", change[0])
		}
		withoutTriggers(t, s.a, change[1], change[2])
		s.Send(200, "POST", at+"/offers/withdraw", fields{"surah": 112, "reason": "r"})
	}
	status, p := s.meanwhile(`UPDATE sources SET state = 'withdrawn' WHERE id = $1`, s.source, func(b *apptest.Browser) (int, fields) {
		return b.Do("POST", at+"/offers", fields{"surah": 112, "text_version_id": v1})
	})
	if status != 422 || !slices.Contains(places422(p), "source.approval") {
		t.Errorf("%d %v", status, p)
	}
	withoutTriggers(t, s.a, `UPDATE sources SET state = 'approved' WHERE id = $1`, s.source)
	s.publishes(fr, v1, 112)
	s.Send(200, "POST", at+"/withdraw", fields{"reason": "They asked for it."})
	if s.isOffered(fr, 112) || s.Send(200, "GET", at, nil)["state"] != "draft" {
		t.Error("the Reciter was withdrawn")
	}
	s.Refused(409, "wrong_state", "POST", at+"/withdraw", fields{"reason": "r"})
	s.Send(200, "POST", "/v1/admin/voice-confirmations/"+voice+"/withdraw", fields{"reason": "r"})
	if p := s.Send(422, "POST", at+"/publish", nil); p["code"] != "voice_not_confirmed" || !slices.Equal(places422(p), []string{"voice.confirmation"}) {
		t.Errorf("%v", p)
	}
	s.confirms(fr)
	s.Send(200, "POST", at+"/publish", nil)
	if !s.isOffered(fr, 112) {
		t.Error("everything is there again")
	}

	publishedAsItFalls(s, fr)
	guardsBehindTheProgram(s, fr, v1)
	// The database keeps all of it, whoever writes.
	for why, sql := range map[string]string{
		"published without an audio check": `INSERT INTO reciter_surahs (reciter_id, surah_id, state) VALUES ($1, 1, 'published')`,
		"the check of another Surah":       `INSERT INTO reciter_surahs (reciter_id, surah_id, state, text_version_id, files_sha256, audio_check_id, bismillah) SELECT reciter_id, 111, state, text_version_id, files_sha256, audio_check_id, bismillah FROM reciter_surahs WHERE reciter_id = $1`,
		"other files than were checked":    `UPDATE reciter_surahs SET files_sha256 = repeat('0', 64) WHERE reciter_id = $1`,
		"no text":                          `UPDATE reciter_surahs SET text_version_id = NULL WHERE reciter_id = $1`,
		"another Bismillah than was heard": `UPDATE reciter_surahs SET bismillah = 'inside_first_ayah' WHERE reciter_id = $1`,
		"back to a draft":                  `UPDATE reciter_surahs SET state = 'draft' WHERE reciter_id = $1`,
		"deleted":                          `DELETE FROM reciter_surahs WHERE reciter_id = $1`,
		"emptied":                          `TRUNCATE reciter_surahs`,
		"a listening that ends beneath it": `UPDATE listening_checks SET ended_at = NOW() WHERE ended_at IS NULL AND reciter_id = $1`,
		"an audio check that changes":      `UPDATE audio_checks SET bismillah = 'separate', files_sha256 = 'x' WHERE reciter_id = $1`,
		"an audio check that goes":         `DELETE FROM audio_checks WHERE reciter_id = $1`,
		"a clearing that changes":          `UPDATE audio_clearings SET reason = 'other' WHERE file_id IN (SELECT id FROM audio_files WHERE reciter_id = $1)`,
	} {
		args := []any{fr}
		if !strings.Contains(sql, "$1") {
			args = nil
		}
		s.fails(why, sql, args...)
	}
	// The night finds what no trigger saw.
	var svc *recitation.Service
	s.a.Process(fx.Populate(&svc))
	if n, err := svc.CheckOffers(t.Context()); n != 0 || err != nil {
		t.Errorf("%d fell, %v", n, err)
	}
	withoutTriggers(t, s.a, `UPDATE audio_files SET is_current = FALSE, superseded_at = NOW() WHERE reciter_id = $1 AND is_current AND ayah_from = 2`, fr)
	if !s.isOffered(fr, 112) {
		t.Fatal("this proves nothing")
	}
	if n, err := svc.CheckOffers(t.Context()); n != 1 || err != nil {
		t.Errorf("%d fell, %v", n, err)
	}
	quietly("a file is gone")
	if n := s.a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'reciter.check_fail' AND actor_kind = 'system' AND changes -> 'surahs_withdrawn' = '[112]'`); n != 1 {
		t.Errorf("%d rows in the audit log", n)
	}
}

// publishedAsItFalls: 112 is published while what it rests on is taken away, both past the
// program. Whoever comes second waits for the first, and is refused.
func publishedAsItFalls(s studio, reciter string) {
	s.t.Helper()
	const publish = `UPDATE reciter_surahs SET state = 'published', reason = '' WHERE reciter_id = $1 AND surah_id = 112`
	begin := func(sql string) pgx.Tx {
		s.t.Helper()
		tx, err := s.a.Pool.Begin(s.t.Context())
		if err != nil {
			s.t.Fatal(err)
		}
		s.t.Cleanup(func() { _ = tx.Rollback(context.WithoutCancel(s.t.Context())) })
		if _, err := tx.Exec(s.t.Context(), sql, reciter); err != nil {
			s.t.Fatal(err)
		}
		return tx
	}
	// second is what has to wait for the end of the first.
	bothAtOnce := func(why string, first pgx.Tx, second func() error) {
		s.t.Helper()
		came := make(chan error, 1)
		go func() { came <- second() }()
		select {
		case err := <-came:
			s.t.Errorf("%s: it did not wait: %v", why, err)
			_ = first.Rollback(s.t.Context())
			return
		case <-time.After(300 * time.Millisecond):
		}
		if err := first.Commit(s.t.Context()); err != nil {
			s.t.Errorf("%s: the first is refused: %v", why, err)
		}
		if err := <-came; err == nil {
			s.t.Errorf("%s: both went through", why)
		}
	}
	// A file that is exchanged goes through the same trigger function.
	const withdraw = `UPDATE listening_checks SET withdrawn_at = NOW(), withdrawn_reason = 'r' WHERE reciter_id = $1 AND surah_id = 112 AND withdrawn_at IS NULL AND ended_at IS NULL`
	hidden := func() {
		withoutTriggers(s.t, s.a, `UPDATE reciter_surahs SET state = 'withdrawn', reason = 'r' WHERE reciter_id = $1 AND surah_id = 112`, reciter)
	}
	hidden()
	first, second := begin(publish), begin(withdraw)
	bothAtOnce("published first", first, func() error { return second.Commit(s.t.Context()) })

	hidden()
	first = begin(withdraw)
	if _, err := first.Exec(s.t.Context(), `SET CONSTRAINTS ALL IMMEDIATE`); err != nil { // as if it were at its end
		s.t.Fatal(err)
	}
	second = begin(`SELECT $1::UUID`)
	bothAtOnce("withdrawn first", first, func() error {
		_, err := second.Exec(s.t.Context(), publish, reciter)
		return errors.Join(err, second.Rollback(s.t.Context()))
	})
	withoutTriggers(s.t, s.a, `UPDATE listening_checks SET withdrawn_at = NULL, withdrawn_reason = '' WHERE reciter_id = $1 AND withdrawn_reason = 'r'`, reciter)

	// Whoever is erased while somebody publishes is not held up.
	first = begin(publish)
	erasing := begin(`UPDATE listening_checks SET created_by = NULL WHERE reciter_id = $1`)
	done := make(chan error, 1)
	go func() { done <- erasing.Commit(s.t.Context()) }()
	select {
	case err := <-done:
		if err != nil {
			s.t.Error(err)
		}
	case <-time.After(5 * time.Second):
		s.t.Error("erasing a person waits for a Reciter")
	}
	if err := first.Commit(s.t.Context()); err != nil {
		s.t.Error(err)
	}
}

// guardsBehindTheProgram: 112 is whole and was checked, and one thing alone is not as it has to be.
func guardsBehindTheProgram(s studio, reciter, version string) {
	s.t.Helper()
	const publish = `UPDATE reciter_surahs SET state = 'published', reason = '' WHERE reciter_id = $1 AND surah_id = 112`
	for _, c := range [][3]string{
		{`UPDATE text_versions SET state = 'draft' WHERE id = $1`, `UPDATE text_versions SET state = 'published' WHERE id = $1`, version},
		{`UPDATE reciters SET reading_fixed_at = NULL WHERE id = $1`, `UPDATE reciters SET reading_fixed_at = NOW() WHERE id = $1`, reciter},
	} {
		withoutTriggers(s.t, s.a, `UPDATE reciter_surahs SET state = 'withdrawn', reason = 'r' WHERE reciter_id = $1 AND surah_id = 112`, reciter)
		withoutTriggers(s.t, s.a, c[0], c[2])
		s.fails("published after "+c[0], publish, reciter)
		withoutTriggers(s.t, s.a, c[1], c[2])
		s.a.Exec(publish, reciter)
	}

	// An audio check names the listening that it rests on, and not that to another Surah.
	const check = `INSERT INTO audio_checks (reciter_id, surah_id, text_version_id, files_sha256, listening_check_id, bismillah)
		SELECT reciter_id, 112, text_version_id, files_sha256, (SELECT id FROM listening_checks WHERE reciter_id = $1 AND surah_id = %d AND ended_at IS NULL AND withdrawn_at IS NULL LIMIT 1), bismillah
		FROM reciter_surahs WHERE reciter_id = $1 AND surah_id = 112`
	withoutTriggers(s.t, s.a, `INSERT INTO listening_checks (reciter_id, surah_id, text_version_id, listened_by, is_not_the_narrator, listened_to_all, files_sha256)
		SELECT reciter_id, 111, text_version_id, 'X', TRUE, TRUE, files_sha256 FROM reciter_surahs WHERE reciter_id = $1 AND surah_id = 112`, reciter)
	s.fails("an audio check with the listening to another Surah", fmt.Sprintf(check, 111), reciter)
	s.a.Exec(fmt.Sprintf(check, 112), reciter)

	// Whoever names no text hears of the newest that passed its check, whenever it came.
	other := s.reciter("names-no-text", nil)
	newer, older := uuid.NewString(), uuid.NewString()
	for id, day := range map[string]string{newer: "2020-06-01", older: "2019-06-01"} {
		withoutTriggers(s.t, s.a, `INSERT INTO text_versions (id, edition_id, state, file_key, file_bytes, file_sha256, retrieved_on, version, released_at, rules, segment_count, passed_at)
			VALUES ($1::UUID, $2, 'draft', 'k', 1, md5($1::UUID::TEXT) || md5($1::UUID::TEXT), '2026-01-01', $3::TEXT, $3::TEXT::TIMESTAMPTZ, 1, 1, NOW())`, id, s.edition, day)
	}
	if got := s.Send(200, "GET", "/v1/admin/reciters/"+other+"/offers/112", nil)["text_version_id"]; got != newer {
		s.t.Errorf("the text of %v, want the newest, %s", got, newer)
	}
	withoutTriggers(s.t, s.a, `DELETE FROM text_versions WHERE id = ANY ($1::UUID[])`, []string{newer, older})
}

// S88 by the database alone, for whoever imports files past the uploads: nobody can read
// 108:2 here, so no file is let in for it, and one that came in all the same covers nothing.
func filesOfNothing(s studio, reciter, version string) {
	s.t.Helper()
	streamed := s.reciter("streamed", fields{"kind": "streamed"})
	// Files like that for 112:1, for each passage of 108 that is asked for.
	insert := func(to, kind, where string) string {
		change := `'id', gen_random_uuid(), 'reciter_id', '` + to + `', 'surah_id', 108, 'ayah_from', p.ayah_from, 'ayah_to', p.ayah_to, 'text_sha256', p.text_sha256, 'created_at', NOW()`
		if kind == "streamed" {
			change += `, 'kind', 'streamed', 'upload_id', NULL, 'object_key', NULL, 'url', 'https://example.org/x.mp3', 'sha256', encode(sha256(p.ayah_from::TEXT::BYTEA), 'hex')`
		}
		return `INSERT INTO audio_files SELECT (jsonb_populate_record(NULL::audio_files, to_jsonb(f) || jsonb_build_object(` + change + `))).*
			FROM audio_files f, reciter_passages('` + to + `', '` + version + `', 108::SMALLINT) p WHERE f.reciter_id = '` + reciter + `' AND f.surah_id = 112 AND f.ayah_from = 1 AND f.is_current AND ` + where
	}
	for to, kind := range map[string]string{reciter: "hosted", streamed: "streamed"} {
		if _, err := s.a.Pool.Exec(s.t.Context(), insert(to, kind, "p.ayah_from = 2")); err == nil || !strings.Contains(err.Error(), "does not read 108:2-2") {
			s.t.Errorf("a %s file for what is not read: %v", kind, err)
		}
	}
	s.a.Exec(insert(streamed, "streamed", "p.ayah_from <> 2"))
	withoutTriggers(s.t, s.a, insert(streamed, "streamed", "p.ayah_from = 2"))
	whole := `SELECT COUNT(*) FROM reciter_passages($1, $2, 108::SMALLINT) p JOIN audio_files f ON f.reciter_id = $1 AND f.surah_id = 108 AND f.ayah_from = p.ayah_from AND f.text_sha256 = p.text_sha256`
	if n := s.a.Count(whole, streamed, version); n != s.a.Count(`SELECT COUNT(*) FROM reciter_passages($1, $2, 108::SMALLINT)`, streamed, version) || n < 3 {
		s.t.Errorf("%d files, this proves nothing", n)
	}
	if n := s.a.Count(`SELECT COUNT(*) WHERE surah_files_sha256($1, $2, 108::SMALLINT) IS NULL`, streamed, version); n != 1 {
		s.t.Error("108 is whole with a file that nobody can have read")
	}
}

// Whoever has all other rights is refused, and whoever has this one gets as far as the Reciter.
func TestEachStepToTheListenersNeedsItsRight(t *testing.T) {
	a := apptest.Start(t)
	few := map[string]*apptest.Browser{}
	for _, right := range []string{"reciter:view", "audio_file:view", "reciter:update", "reciter:publish"} {
		others := slices.DeleteFunc(slices.Clone(recitationPermissions), func(p string) bool { return p == right })
		address := "no-" + strings.ReplaceAll(right, ":", "-") + "@b.test"
		few[right] = a.SignUp(address, password)
		a.Grant(address, "All but "+right, others...)
	}
	b := a.SignUp(admin, password)
	a.Grant(admin, "Recitation", recitationPermissions...)
	id := uuid.NewString()
	of, file := "/v1/admin/reciters/"+id, "/v1/admin/audio-files/"+id
	sha := strings.Repeat("0", 64)
	for _, c := range []struct {
		right, method, path string
		body                any
	}{
		{"audio_file:view", "GET", of + "/audio-findings", nil},
		{"audio_file:view", "GET", of + "/offers", nil},
		{"audio_file:view", "GET", of + "/offers/112", nil},
		{"audio_file:view", "GET", file + "/address", nil},
		{"audio_file:view", "GET", file + "/cover", nil},
		{"reciter:update", "POST", file + "/clear", fields{"finding": "clipping", "reason": "r"}},
		{"reciter:update", "POST", of + "/audio-checks", fields{"surah": 1, "files_sha256": sha}},
		{"reciter:publish", "POST", of + "/offers", fields{"surah": 1}},
		{"reciter:publish", "POST", of + "/offers/withdraw", fields{"surah": 1, "reason": "r"}},
		{"reciter:publish", "POST", of + "/publish", nil},
		{"reciter:publish", "POST", of + "/demo", nil},
		{"reciter:publish", "POST", of + "/withdraw", fields{"reason": "r"}},
		{"reciter:view", "GET", "/v1/admin/ending-offers", nil},
	} {
		few[c.right].Refused(403, "insufficient_permissions", c.method, c.path, c.body)
		want := 404
		if strings.HasSuffix(c.path, "ending-offers") {
			want = 200
		}
		if status, p := b.Do(c.method, c.path, c.body); status != want {
			t.Errorf("%s %s with %s: %d %v", c.method, c.path, c.right, status, p)
		}
	}
}

// Arabic needs no text, and one file for each Ayah.
func TestAnArabicSurahIsPublished(t *testing.T) {
	s := atStudio(t)
	ar := s.arabic("a-reciter", nil)
	at := "/v1/admin/reciters/" + ar
	permit(s.Browser, s.source, fields{"uses": []string{"audio_hosting", "storage"}})
	s.confirms(ar)
	s.hears(ar, "", 112, tone(t, 1), tone(t, 2), tone(t, 3), tone(t, 4))
	s.checked(ar, "", 112)
	s.Refused(422, "validation_failed", "POST", at+"/offers", fields{"surah": 112, "text_version_id": s.source})
	s.publishes(ar, "", 112)
	s.Send(200, "POST", at+"/publish", nil)
	if !s.isOffered(ar, 112) {
		t.Error("it is not offered")
	}
	s.Send(201, "POST", "/v1/admin/country-blocks", fields{"reciter_id": ar, "country": "FR", "reason": "A court said so."})
	if all := s.Send(200, "GET", at+"/offers", nil); fmt.Sprint(all["blocked_in"]) != "[FR]" || all["offered"] != 1.0 {
		t.Errorf("%v", all["blocked_in"])
	}
	s.Send(200, "POST", at+"/disable", nil)
	if s.isOffered(ar, 112) {
		t.Error("it is disabled")
	}
	s.Refused(409, "wrong_state", "POST", at+"/offers", fields{"surah": 1})
}
