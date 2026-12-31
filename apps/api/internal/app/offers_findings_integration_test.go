//go:build integration

package app_test

import (
	"fmt"
	"math/rand/v2"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/apptest"
)

// What a machine finds, and above all what it does not: a slow voice, a fast one and long
// verses are no findings, and an exchanged file is one (ADM-20).
func TestWhatIsUnusualInTheFiles(t *testing.T) {
	a := apptest.Start(t)
	ingested(t, a)
	w, voices := kinds(false)
	w.put(t, a)
	defer w.emptied(t, a)
	seed := rand.Uint64()
	r := rand.New(rand.NewPCG(seed, 3))
	voice := func(perLetter float64) uuid.UUID { // reads 1:1, some disjoint letters and the last 37 Surahs at this pace, and never twice the same
		id := uuid.New()
		withoutTriggers(t, a, `INSERT INTO reciters (id, slug, name, language_id, source_id, kind, commissioned, style, riwayah, read_by_a_man)
			SELECT $1::UUID, 'v-' || $1::UUID, 'N', id, $2, 'streamed', FALSE, 'murattal', 'hafs', TRUE FROM languages WHERE tag = 'ar'`, id, voices["arabic"].source)
		withoutTriggers(t, a, `INSERT INTO audio_files (reciter_id, kind, surah_id, ayah_from, ayah_to, url, sha256, bytes, duration_ms, loudness_lufs, true_peak_db, bit_rate, sample_rate, channels,
				silence_start_ms, silence_end_ms, silence_inside_ms, full_scale_samples, noise_db, abrupt_end, tag_bytes, stray_bytes, findings, evidence, evidence_note, text_sha256, is_current)
			SELECT $1::UUID, 'streamed', x.surah_id, x.number, x.number, 'https://example.org/x.mp3', encode(sha256(convert_to($1::UUID || ' ' || x.surah_id || ' ' || x.number, 'UTF8')), 'hex'), 1000,
				(400 + 300 + x.letters * $2::DOUBLE PRECISION * (0.75 + 0.5 * random()))::INTEGER, -18, -3, 128000, 44100, 1, 400, 300, 900, x.letters, -60, FALSE, 0, 0, '{}', '', '', x.sha256, TRUE
			FROM (SELECT surah_id, number, 5 + length(text) AS letters, sha256 FROM ayahs WHERE surah_id >= 78 OR number = 1 AND surah_id IN (1, 2, 36) OR (surah_id, number) IN ((42, 2), (42, 3))
				UNION ALL SELECT id, 0, 5 + length(bismillah), encode(sha256(convert_to(bismillah, 'UTF8')), 'hex') FROM surahs WHERE id >= 78) x`, id, perLetter)
		return id
	}
	slow, fast := voice(260), voice(45)
	found := func(id uuid.UUID) (out []string) {
		for _, row := range a.Rows(`SELECT concat_ws(' ', surah_id || ':' || ayah_from, finding, CASE WHEN is_cleared THEN 'cleared' END, NULLIF(cardinality(about), 0)) FROM audio_findings('` + id.String() + `', NULL, NULL) ORDER BY surah_id, ayah_from, finding`) {
			out = append(out, row[0])
		}
		return out
	}
	is := func(id uuid.UUID, want ...string) {
		t.Helper()
		if got := found(id); !slices.Equal(got, want) {
			t.Errorf("seed %d: found %v, want %v", seed, got, want)
		}
	}
	is(slow)
	is(fast)

	// Disjoint letters are read by their names, for as long as it takes. No other verse is.
	list := `SELECT string_agg(surah_id || ':' || number, ' ' ORDER BY surah_id, number) FROM ayahs WHERE `
	spelled, unsigned := a.Rows(list + `is_disjoint_letters(surah_id, number, number)`)[0][0], a.Rows(list + `text !~ '[\u064B-\u0652\u0670]'`)[0][0]
	if spelled != unsigned || len(strings.Fields(spelled)) != 20 {
		t.Errorf("disjoint letters are %s, and without a vowel sign %s", spelled, unsigned)
	}
	if got := a.Rows(`SELECT concat_ws(' ', is_disjoint_letters(42::SMALLINT, 1::SMALLINT, 2::SMALLINT), is_disjoint_letters(42::SMALLINT, 1::SMALLINT, 3::SMALLINT),
		is_disjoint_letters(2::SMALLINT, 0::SMALLINT, 0::SMALLINT), is_disjoint_letters(2::SMALLINT, 1::SMALLINT, 2::SMALLINT))`)[0][0]; got != "t f f f" {
		t.Errorf("passages of nothing but disjoint letters: %s", got)
	}
	for _, id := range []uuid.UUID{slow, fast} {
		withoutTriggers(t, a, `UPDATE audio_files SET duration_ms = duration_ms * 40 WHERE reciter_id = $1 AND (surah_id, ayah_from) IN ((2, 1), (36, 1), (42, 2), (42, 3))`, id)
		is(id, "42:3 length")
		withoutTriggers(t, a, `UPDATE audio_files SET duration_ms = duration_ms / 40 WHERE reciter_id = $1 AND (surah_id, ayah_from) IN ((2, 1), (36, 1), (42, 2), (42, 3))`, id)
	}

	// Two files stand in each other's place: a long verse and a short one.
	set := func(id uuid.UUID, surah, ayah int, change string) {
		t.Helper()
		withoutTriggers(t, a, `UPDATE audio_files SET `+change+` WHERE reciter_id = $1 AND surah_id = $2 AND ayah_from = $3`, id, surah, ayah)
	}
	long, short := a.Count(`SELECT duration_ms FROM audio_files WHERE reciter_id = $1 AND surah_id = 98 AND ayah_from = 6`, slow), a.Count(`SELECT duration_ms FROM audio_files WHERE reciter_id = $1 AND surah_id = 108 AND ayah_from = 1`, slow)
	set(slow, 98, 6, fmt.Sprint(`duration_ms = `, short))
	set(slow, 108, 1, fmt.Sprint(`duration_ms = `, long))
	is(slow, "98:6 length", "108:1 length")
	is(fast)
	set(slow, 98, 6, fmt.Sprint(`duration_ms = `, long))
	set(slow, 108, 1, fmt.Sprint(`duration_ms = `, short))

	// Each of the others alone, just under its limit and just over it.
	for _, c := range []struct{ under, over, finding string }{
		{`silence_start_ms = 3000, duration_ms = duration_ms + 2600`, `silence_start_ms = 3001, duration_ms = duration_ms + 2601`, "silence"},
		{`silence_end_ms = 3000, duration_ms = duration_ms + 2700`, `silence_end_ms = 3001, duration_ms = duration_ms + 2701`, "silence"},
		{`silence_inside_ms = 5000`, `silence_inside_ms = 5001`, "silence"},
		{`full_scale_samples = 0.05 * duration_ms`, `full_scale_samples = 0.2 * duration_ms`, "clipping"},
		{`abrupt_end = FALSE`, `abrupt_end = TRUE`, "cut_off"},
		{`loudness_lufs = -20`, `loudness_lufs = -20.1`, "quiet"},
		{`findings = '{}'`, `findings = '{cover}'`, "cover"},
		{`findings = '{}'`, `findings = '{tags}'`, "tags"},
		{`findings = '{}'`, `findings = '{trailing_bytes}'`, "trailing_bytes"},
		{`findings = '{}'`, `findings = '{silence_unclear}'`, "silence_unclear"},
	} {
		surah := 78 + r.IntN(30)
		row := a.Rows(fmt.Sprintf(`SELECT duration_ms || '' FROM audio_files WHERE reciter_id = '%s' AND surah_id = %d AND ayah_from = 1`, fast, surah))[0][0]
		back := `silence_start_ms = 400, silence_end_ms = 300, silence_inside_ms = 900, full_scale_samples = 20, abrupt_end = FALSE, loudness_lufs = -18, findings = '{}', duration_ms = ` + row
		set(fast, surah, 1, c.under)
		is(fast)
		set(fast, surah, 1, back)
		set(fast, surah, 1, c.over)
		is(fast, fmt.Sprintf("%d:1 %s", surah, c.finding))
		set(fast, surah, 1, back)
	}

	// Each finding is cleared by itself: whoever looked at the cover did not hear that the end is missing.
	set(fast, 110, 1, `abrupt_end = TRUE, findings = '{cover}'`)
	a.Exec(`INSERT INTO audio_clearings (file_id, finding, about, reason) SELECT f.file_id, 'cover', '{}', 'r' FROM audio_findings($1, NULL, NULL) f WHERE f.finding = 'cover'`, fast)
	is(fast, "110:1 cover cleared", "110:1 cut_off")
	set(fast, 110, 1, `abrupt_end = FALSE, findings = '{}'`)

	// The same bytes: in another Surah, and in another voice. A Bismillah may well be the same in all Surahs.
	set(fast, 112, 1, `sha256 = repeat('a', 64)`)
	set(slow, 113, 2, `sha256 = repeat('a', 64)`)
	is(slow, "113:2 same_bytes 1")
	is(fast, "112:1 same_bytes 1")
	a.Exec(`INSERT INTO audio_clearings (file_id, finding, about, reason) SELECT f.file_id, f.finding, f.about, 'r' FROM audio_findings($1, NULL, NULL) f`, fast)
	is(fast, "112:1 same_bytes cleared 1")
	set(fast, 114, 1, `sha256 = repeat('a', 64)`) // a place more than was cleared
	is(fast, "112:1 same_bytes 2", "114:1 same_bytes 2")
	is(slow, "113:2 same_bytes 2")
	withoutTriggers(t, a, `UPDATE audio_files SET sha256 = md5(random()::TEXT) || md5(random()::TEXT) WHERE sha256 = repeat('a', 64)`)
	withoutTriggers(t, a, `UPDATE audio_files SET sha256 = repeat('b', 64) WHERE reciter_id = $1 AND (ayah_from = 0 OR surah_id = 1)`, slow)
	withoutTriggers(t, a, `UPDATE audio_files SET sha256 = repeat('c', 64) WHERE reciter_id = $1 AND (ayah_from = 0 OR surah_id = 1)`, fast)
	is(slow)
	is(fast)
	// Of another voice it is a mistake, in either place.
	places := a.Count(`SELECT COUNT(*) FROM audio_files WHERE reciter_id = $1 AND sha256 = repeat('b', 64)`, slow)
	for _, at := range [][2]int{{112, 0}, {1, 1}} {
		set(fast, at[0], at[1], `sha256 = repeat('b', 64)`)
		is(fast, fmt.Sprintf("%d:%d same_bytes %d", at[0], at[1], places))
		if got := found(slow); len(got) != places {
			t.Errorf("its Bismillah lies with another voice at %v: %v", at, got)
		}
		set(fast, at[0], at[1], `sha256 = repeat('c', 64)`)
	}

	// A translation is as long as what is read of it: 112:1 is mostly words that the translator added.
	text := uuid.New()
	withoutTriggers(t, a, `INSERT INTO text_versions (id, edition_id, state, file_key, file_bytes, file_sha256, retrieved_on, version, released_at, rules, segment_count, passed_at)
		VALUES ($1, $2, 'draft', 'k', 1, repeat('a', 64), '2026-01-01', '2', '2026-06-01', 1, 1, NOW())`, text, voices["translation"].edition)
	withoutTriggers(t, a, `INSERT INTO segments (text_version_id, surah_id, ayah_from, ayah_to, raw, notes_raw, runs, notes, spoken, raw_sha256, spoken_sha256, spoken_without_added_sha256)
		SELECT $1::UUID, surah_id, number, number, w || x, '', jsonb_build_array(jsonb_build_object('k', 'text', 's', w), jsonb_build_object('k', 'added', 's', x)), '[]', w || x, encode(sha256(convert_to(w || x, 'UTF8') || '\x00'::BYTEA), 'hex'),
			encode(sha256(convert_to(w || x, 'UTF8')), 'hex'), encode(sha256(convert_to(w, 'UTF8')), 'hex')
		FROM (SELECT surah_id, number, rpad(surah_id || ' ' || number, CASE WHEN (surah_id, number) = (112, 1) THEN 10 ELSE 40 END, 'w') AS w, CASE WHEN (surah_id, number) = (112, 1) THEN repeat('x', 40) ELSE '' END AS x
			FROM ayahs WHERE surah_id IN (108, 112)) y`, text)
	for _, readsAdded := range []bool{true, false} {
		id := uuid.New()
		withoutTriggers(t, a, `INSERT INTO reciters (id, slug, name, language_id, source_id, edition_id, kind, commissioned, reads_added, reads_notes, reads_bismillah)
			SELECT $1::UUID, 'v-' || $1::UUID, 'N', language_id, source_id, edition_id, 'streamed', FALSE, $2, FALSE, FALSE FROM reciters WHERE id = $3`, id, readsAdded, voices["translation"].id)
		withoutTriggers(t, a, `INSERT INTO audio_files (reciter_id, kind, surah_id, ayah_from, ayah_to, url, sha256, bytes, duration_ms, loudness_lufs, true_peak_db, bit_rate, sample_rate, channels,
				silence_start_ms, silence_end_ms, silence_inside_ms, full_scale_samples, noise_db, abrupt_end, tag_bytes, stray_bytes, findings, text_version_id, evidence, evidence_note, text_sha256, is_current)
			SELECT $1::UUID, 'streamed', surah_id, ayah_from, ayah_to, 'https://example.org/x.mp3', encode(sha256(convert_to($1::UUID || ' ' || surah_id || ' ' || ayah_from, 'UTF8')), 'hex'), 1000,
				100 * (5 + CASE WHEN $2 THEN length(spoken) ELSE length(runs -> 0 ->> 's') END), -18, -3, 128000, 44100, 1, 0, 0, 0, 0, -60, FALSE, 0, 0, '{}', $3, 'listening', 'r',
				CASE WHEN $2 THEN spoken_sha256 ELSE spoken_without_added_sha256 END, TRUE FROM segments WHERE text_version_id = $3`, id, readsAdded, text)
		of := `SELECT surah_id || ':' || ayah_from || ' ' || finding FROM audio_findings('` + id.String() + `', '` + text.String() + `', NULL) ORDER BY 1`
		if got := a.Rows(of); len(got) != 0 {
			t.Errorf("reads the added words: %t: found %v", readsAdded, got)
		}
		set(id, 112, 1, `duration_ms = 3000`) // too long for one of them, and too short for the other
		if got := a.Rows(of); len(got) != 1 || got[0][0] != "112:1 length" {
			t.Errorf("reads the added words: %t: found %v", readsAdded, got)
		}
	}

	// With a few files nobody knows the pace: only what no human reads is found.
	withoutTriggers(t, a, `DELETE FROM audio_files WHERE reciter_id = $1 AND (surah_id, ayah_from) <> (108, 1)`, slow)
	is(slow)
	set(slow, 108, 1, `duration_ms = 900000`)
	is(slow, "108:1 length")
}

// While something is published, something else that it needs changes. Whoever is first, what is
// offered in the end is what the rule allows, and a Surah never stays published with other
// files than were heard.
func TestPublishingWhileSomethingChanges(t *testing.T) {
	s := atStudio(t)
	ar := s.arabic("a-reciter", nil)
	at := "/v1/admin/reciters/" + ar
	permit(s.Browser, s.source, fields{"uses": []string{"audio_hosting", "storage"}})
	s.confirms(ar)
	s.hears(ar, "", 112, tone(t, 1), tone(t, 2), tone(t, 3), tone(t, 4))
	s.checked(ar, "", 112)
	publish := func(b *apptest.Browser) (int, fields) { return b.Do("POST", at+"/offers", fields{"surah": 112}) }
	locked := `WITH held AS MATERIALIZED (SELECT id FROM sources WHERE id = '` + s.source + `' FOR UPDATE) `
	for change, c := range map[string]struct{ sql, back, want string }{
		"the Source":     {`UPDATE sources SET state = 'withdrawn' WHERE id = $1 AND EXISTS (SELECT FROM held)`, `UPDATE sources SET state = 'approved' WHERE id = $1`, "permission_missing"},
		"a permission":   {`UPDATE permission_records SET withdrawn_at = NOW(), withdrawn_reason = 'r' WHERE source_id = $1 AND 'storage' = ANY (uses) AND EXISTS (SELECT FROM held)`, "", "permission_missing"},
		"the voice":      {`UPDATE voice_confirmations SET withdrawn_at = NOW(), withdrawn_reason = 'r' WHERE withdrawn_at IS NULL AND reciter_id IN (SELECT id FROM reciters WHERE source_id = $1) AND EXISTS (SELECT FROM held)`, "", "voice_not_confirmed"},
		"the listening":  {`UPDATE listening_checks SET withdrawn_at = NOW(), withdrawn_reason = 'r' WHERE withdrawn_at IS NULL AND reciter_id IN (SELECT id FROM reciters WHERE source_id = $1) AND EXISTS (SELECT FROM held)`, "", "audio_check_missing"},
		"the Reciter is": {`UPDATE reciters SET state = 'disabled' WHERE source_id = $1 AND EXISTS (SELECT FROM held)`, `UPDATE reciters SET state = 'draft' WHERE source_id = $1`, "wrong_state"},
	} {
		status, p := s.meanwhile(locked+c.sql, s.source, publish)
		if status == 200 {
			t.Errorf("%s changed, and the Surah was published: %v", change, p)
		} else if p["code"] != c.want {
			t.Errorf("%s: %v", change, p)
		}
		if s.a.Count(`SELECT COUNT(*) FROM reciter_surahs`) != 0 {
			t.Fatalf("%s changed, and the Surah is published", change)
		}
		if c.back != "" {
			s.a.Exec(c.back, s.source)
			continue
		}
		permit(s.Browser, s.source, fields{"uses": []string{"audio_hosting", "storage"}})
		s.confirms(ar)
		s.checked(ar, "", 112)
	}
	s.publishes(ar, "", 112)
	s.Send(200, "POST", at+"/publish", nil)

	// Both at once, over and over: a file arrives, or the listening is withdrawn, while the Surah is published.
	outcomes := map[string]int{}
	for i := range 8 {
		s.checked(ar, "", 112)
		if s.offer(ar, 112)["state"] == "published" {
			s.Send(200, "POST", at+"/offers/withdraw", fields{"surah": 112, "reason": "r"})
		}
		check := listOf(s.Browser, at+"/listening-checks")[0]["id"].(string)
		file := tone(t, 20+i)
		var group sync.WaitGroup
		status := 0
		group.Go(func() {
			one := s.a.Browser()
			one.ActAs(s.Browser)
			status, _ = publish(one)
		})
		group.Go(func() {
			one := s.a.Browser()
			one.ActAs(s.Browser)
			if i%2 == 0 {
				batch := one.Upload(202, audioAt(ar, 112, 1, 1, url.Values{}), file)
				s.ended(batch["batch_id"].(string), "accepted")
			} else {
				one.Send(200, "POST", "/v1/admin/listening-checks/"+check+"/withdraw", fields{"reason": "r"})
			}
		})
		group.Wait()
		outcomes[fmt.Sprint(status)]++
		if n := s.a.Count(`SELECT COUNT(*) FROM reciter_surahs rs WHERE rs.state = 'published' AND NOT surah_stands(rs)`) + s.a.Count(`SELECT COUNT(*) FROM offered_recitation`); n != 0 {
			t.Errorf("round %d, answer %d: offered with files that nobody heard", i, status)
		}
	}
	t.Log("answers:", outcomes)
}

// The same content in a demo installation: it is shown without permissions, and never without a check.
func TestADemoShowsWhatWaitsForItsPermission(t *testing.T) {
	s := atStudio(t)
	ar := s.arabic("a-reciter", nil)
	at := "/v1/admin/reciters/" + ar
	s.hears(ar, "", 112, tone(t, 1), tone(t, 2), tone(t, 3), tone(t, 4))
	s.checked(ar, "", 112)
	s.Send(200, "POST", at+"/demo", nil)
	s.Refused(409, "wrong_state", "POST", at+"/demo", nil)
	if p := s.Send(422, "POST", at+"/offers", fields{"surah": 112}); !strings.Contains(fmt.Sprint(places422(p)), "reciter.published") {
		t.Errorf("in a public installation: %v", p)
	}
	withoutTriggers(t, s.a, `UPDATE installation SET mode = 'demo'`)
	defer withoutTriggers(t, s.a, `UPDATE installation SET mode = 'public'`)
	if one := s.publishes(ar, "", 112); len(missing(one["missing"])) != 0 || !s.isOffered(ar, 112) {
		t.Errorf("%v", one)
	}
	if n := s.a.Count(`SELECT COUNT(*) FROM offered_recitation WHERE is_demo`); n != 1 {
		t.Errorf("%d are marked", n)
	}
	if p := s.Send(422, "POST", at+"/publish", nil); !slices.Equal(places422(p), []string{"permission.audio_hosting", "permission.storage", "voice.confirmation"}) {
		t.Errorf("published by way of the demo: %v", p)
	}
	s.Send(200, "POST", "/v1/admin/sources/"+s.source+"/withdraw", fields{"reason": "They declined."})
	if s.isOffered(ar, 112) {
		t.Error("they declined (SRC-19)")
	}
}
