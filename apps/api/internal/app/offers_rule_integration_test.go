//go:build integration

package app_test

import (
	"fmt"
	"maps"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/apudiu/quranprism/api/internal/apptest"
)

// The rule on which the product stands: may this Surah of this voice be heard now, and where
// (contracts 1)? These tests write straight into the tables, past all triggers, because the
// view has to be right whatever stands there.

// world is a catalog as the contract speaks of it.
type world struct {
	demo      bool
	sources   map[uuid.UUID]string // the state
	disabled  map[string]bool      // Languages, by tag
	editions  map[uuid.UUID]*anEdition
	texts     []aText
	voices    []*aVoice
	records   []record
	blocks    []block
	confirmed []statement
	listened  []listening
	surahs    []aSurah
}

type anEdition struct {
	source             uuid.UUID
	language           string
	state              string
	translatorDisabled bool
}

type aText struct {
	id, edition uuid.UUID
	state       string // of those that passed their check
	released    int    // later is newer
	words       map[int16]string
	notes       map[int16]string
}

type aVoice struct {
	id, source, edition uuid.UUID // no Edition: Arabic
	kind, state         string
	commissioned        bool
}

type statement struct {
	reciter     uuid.UUID
	isWithdrawn bool
}

type listening struct {
	reciter, text      uuid.UUID
	surah              int16
	files              string
	isWithdrawn, ended bool
}

type aSurah struct {
	reciter, text uuid.UUID
	surah         int16
	state, files  string
}

// put writes a world into the tables, all of it at once.
func (w *world) put(t *testing.T, a *apptest.App) {
	t.Helper()
	b := &pgx.Batch{}
	b.Queue(`SET LOCAL session_replication_role = replica`)
	mode := map[bool]string{true: "demo", false: "public"}[w.demo]
	b.Queue(`UPDATE installation SET mode = $1`, mode)
	b.Queue(`UPDATE languages SET is_disabled = tag = ANY (COALESCE($1::TEXT[], '{}'))`, slices.Collect(maps.Keys(w.disabled)))
	for s, state := range w.sources {
		b.Queue(`INSERT INTO sources (id, slug, name, kind, url, description, criteria, reason, decided_at, state)
			VALUES ($1::UUID, 's-' || $1::UUID, 'S', 'publisher', 'https://example.org', 'd', '{recognised_publisher, named_translator, identifiable_edition, traceable_origin, no_copy}', 'r', NOW(), $2)`, s, state)
	}
	for id, e := range w.editions {
		b.Queue(`INSERT INTO translators (id, language_id, name, is_disabled) SELECT $1::UUID, l.id, 'T ' || $1::UUID, $2 FROM languages l WHERE l.tag = $3`, id, e.translatorDisabled, e.language)
		b.Queue(`INSERT INTO editions (id, slug, translator_id, source_id, title, state) VALUES ($1::UUID, 'e-' || $1::UUID, $1, $2, 'T', $3)`, id, e.source, e.state)
	}
	for _, x := range w.texts {
		b.Queue(`INSERT INTO text_versions (id, edition_id, state, file_key, file_bytes, file_sha256, retrieved_on, version, released_at, rules, segment_count, passed_at, reason)
			VALUES ($1::UUID, $2, $3, 'k', 1, repeat(replace($1::UUID::TEXT, '-', ''), 2), '2026-01-01', '1', '2026-01-01'::TIMESTAMPTZ + $4::INTEGER * INTERVAL '1 day', 1, 1, NOW(), 'r')`, x.id, x.edition, x.state, x.released)
		for surah, words := range x.words {
			b.Queue(`INSERT INTO segments (text_version_id, surah_id, ayah_from, ayah_to, raw, notes_raw, runs, notes, spoken, raw_sha256, spoken_sha256, spoken_without_added_sha256)
				SELECT $1, $2, 1, 1, w, $4, jsonb_build_array(jsonb_build_object('k', 'text', 's', w)), '[]', w, encode(sha256(convert_to(w, 'UTF8') || '\x00'::BYTEA || convert_to($4, 'UTF8')), 'hex'),
				encode(sha256(convert_to(w, 'UTF8')), 'hex'), encode(sha256(convert_to(w, 'UTF8')), 'hex') FROM (SELECT $3::TEXT AS w) x`, x.id, surah, words, x.notes[surah])
		}
	}
	for _, v := range w.voices {
		b.Queue(`INSERT INTO reciters (id, slug, name, language_id, source_id, edition_id, kind, commissioned, state, style, riwayah, read_by_a_man, reads_added, reads_notes, reads_bismillah)
			SELECT $1::UUID, 'v-' || $1::UUID, 'N', l.id, $2, $3::UUID, $4, $5, $6, CASE WHEN $3::UUID IS NULL THEN 'murattal' END, CASE WHEN $3::UUID IS NULL THEN 'hafs' END,
			CASE WHEN $3::UUID IS NULL THEN TRUE END, CASE WHEN $3::UUID IS NOT NULL THEN FALSE END, CASE WHEN $3::UUID IS NOT NULL THEN FALSE END, CASE WHEN $3::UUID IS NOT NULL THEN FALSE END
			FROM languages l WHERE l.tag = $7`, v.id, v.source, id(v.edition), v.kind, v.commissioned, v.state, w.languageOf(v))
	}
	for _, r := range w.records {
		b.Queue(`INSERT INTO permission_records (id, source_id, follows_id, uses, whole_source, worldwide, countries, valid_from, valid_until, credit, update_duties,
			only_while_text_is_latest, document_key, document_name, document_type, document_bytes, document_sha256, withdrawn_at, withdrawn_reason)
			VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::TEXT[], '{}'), $8::TEXT::DATE, NULLIF($9::TEXT, '')::DATE, 'c', '', $10, 'k', 'n', 't', 1, repeat('0', 64), CASE WHEN $11 THEN NOW() END, 'r')`,
			r.id, r.source, id(r.follows), r.uses, !r.named, len(r.countries) == 0, r.countries, r.from, r.until, r.onlyLatest, r.isWithdrawn)
		for _, e := range r.editions {
			b.Queue(`INSERT INTO permission_scope (record_id, source_id, edition_id) VALUES ($1, $2, $3)`, r.id, r.source, e)
		}
		for _, c := range r.reciters {
			b.Queue(`INSERT INTO permission_scope (record_id, source_id, reciter_id) VALUES ($1, $2, $3)`, r.id, r.source, c)
		}
	}
	for _, k := range w.blocks {
		b.Queue(`INSERT INTO country_blocks (source_id, edition_id, reciter_id, country, reason) VALUES ($1, $2, $3, $4, 'r')`, id(k.source), id(k.edition), id(k.reciter), k.country)
	}
	for _, c := range w.confirmed {
		b.Queue(`INSERT INTO voice_confirmations (reciter_id, commissioned, confirmed_by, confirmed_on, document_key, document_name, document_type, document_bytes, document_sha256, take_keys, withdrawn_at, withdrawn_reason)
			SELECT id, commissioned, 'W', '2026-01-01', 'k', 'n', 't', 1, repeat('0', 64), CASE WHEN commissioned THEN '{x}'::TEXT[] ELSE '{}' END, CASE WHEN $2 THEN NOW() END, 'r' FROM reciters WHERE id = $1`, c.reciter, c.isWithdrawn)
	}
	for _, l := range w.listened {
		b.Queue(`INSERT INTO listening_checks (reciter_id, surah_id, text_version_id, listened_by, is_not_the_narrator, listened_to_all, files_sha256, ended_at, withdrawn_at, withdrawn_reason)
			VALUES ($1, $2, $3, 'L', TRUE, TRUE, $4, CASE WHEN $5 THEN NOW() END, CASE WHEN $6 THEN NOW() END, 'r')`, l.reciter, l.surah, id(l.text), l.files, l.ended, l.isWithdrawn)
	}
	for _, s := range w.surahs {
		b.Queue(`INSERT INTO reciter_surahs (reciter_id, surah_id, state, text_version_id, files_sha256, reason) VALUES ($1, $2, $3, $4, $5, CASE WHEN $3 = 'withdrawn' THEN 'r' ELSE '' END)`,
			s.reciter, s.surah, s.state, id(s.text), s.files)
	}
	if err := pgx.BeginFunc(t.Context(), a.Pool, func(tx pgx.Tx) error { return tx.SendBatch(t.Context(), b).Close() }); err != nil {
		t.Fatal(err)
	}
	a.Exec(`ANALYZE`)
}

func (w *world) languageOf(v *aVoice) string {
	if v.edition == uuid.Nil {
		return "ar"
	}
	return w.editions[v.edition].language
}

// isLatest is S15 and S98: the newest text of the Edition that passed its check, or the same words and notes.
func (w *world) isLatest(text uuid.UUID, surah int16) bool {
	var this, newest *aText
	for i, x := range w.texts {
		if x.id == text {
			this = &w.texts[i]
		}
	}
	if this == nil {
		return false
	}
	for i, x := range w.texts {
		if x.edition == this.edition && x.state != "refused" && (newest == nil || x.released > newest.released) {
			newest = &w.texts[i]
		}
	}
	return newest != nil && (this.id == newest.id || this.words[surah] == newest.words[surah] && this.notes[surah] == newest.notes[surah])
}

// needs are the uses of point 3, each with the Source that has to allow it.
func (w *world) needs(v *aVoice) map[string]uuid.UUID {
	uses := map[string]uuid.UUID{}
	if v.edition != uuid.Nil {
		e := w.editions[v.edition]
		if !w.demo || e.state != "demo" {
			uses["text_display"] = e.source
		}
		if v.commissioned {
			uses["recording"] = e.source
		}
	}
	if !w.demo || v.state != "demo" {
		if v.kind == "streamed" {
			uses["audio_streaming"] = v.source
		} else {
			uses["audio_hosting"], uses["storage"] = v.source, v.source
		}
	}
	return uses
}

// broken is the contract once more, in Go and by its words: all that does not hold of the
// five points. A Surah is offered if there is nothing.
func (w *world) broken(v *aVoice, s aSurah) []string {
	no := map[string]bool{}
	out := func(state string) bool { return state == "published" || w.demo && state == "demo" }
	// 1. The Reciter is published and not disabled. For a translation, so is its Edition, the
	// Translator is not disabled, and the text is a published one of this Edition.
	no["reciter.published"] = !out(v.state)
	latest := true
	if v.edition != uuid.Nil {
		e := w.editions[v.edition]
		no["edition.published"] = !out(e.state)
		no["translator.enabled"] = e.translatorDisabled
		no["text.published"] = !slices.ContainsFunc(w.texts, func(x aText) bool { return x.id == s.text && x.edition == v.edition && x.state == "published" })
		no["edition.source"] = w.sources[e.source] != "approved" // 2.
		latest = w.isLatest(s.text, s.surah)
	} else {
		no["text.published"] = s.text != uuid.Nil
	}
	no["source.approval"] = w.sources[v.source] != "approved" // 2. Every Source involved.
	// 3. Each use is covered by some record that is in force today.
	for use, source := range w.needs(v) {
		q := question{use: use, source: source, edition: v.edition, reciter: v.id, day: inDays(0), latest: &latest}
		if _, covered := plainly(q, w.records, nil, nil); covered {
			continue
		}
		q.latest = new(true)
		_, ifNewer := plainly(q, w.records, nil, nil)
		no["text.latest"] = no["text.latest"] || ifNewer
		no["permission."+use] = !ifNewer
	}
	// 4. A human voice, and for what we had recorded a listener who is not the narrator.
	no["voice.confirmation"] = (!w.demo || v.state != "demo") && !slices.ContainsFunc(w.confirmed, func(c statement) bool { return c.reciter == v.id && !c.isWithdrawn })
	no["audio.listening"] = v.commissioned && !slices.ContainsFunc(w.listened, func(l listening) bool {
		return l.reciter == v.id && l.surah == s.surah && l.text == s.text && l.files == s.files && !l.ended && !l.isWithdrawn
	})
	no["surah.published"] = s.state != "published" // 5.
	var names []string
	for what, is := range no {
		if is {
			names = append(names, what)
		}
	}
	slices.Sort(names)
	return names
}

// blockedIn is the second version of blocked_in: by a block on the voice, its Edition or a
// Source of either, or since a use of something that is offered is not allowed there.
func (w *world) blockedIn(v *aVoice, country *string, countries []string) bool {
	latest := map[bool]bool{}
	for _, s := range w.surahs {
		if s.reciter == v.id && len(w.broken(v, s)) == 0 {
			latest[v.edition == uuid.Nil || w.isLatest(s.text, s.surah)] = true
		}
	}
	if len(latest) == 0 {
		latest[true] = true
	}
	sources := []uuid.UUID{v.source}
	if v.edition != uuid.Nil {
		sources = append(sources, w.editions[v.edition].source)
	}
	for _, b := range w.blocks {
		if b.source != uuid.Nil && slices.Contains(sources, b.source) || b.edition != uuid.Nil && b.edition == v.edition || b.reciter == v.id {
			if country == nil || !slices.Contains(countries, *country) || *country == b.country {
				return true
			}
		}
	}
	for use, source := range w.needs(v) {
		for is := range latest {
			if in, _ := plainly(question{use: use, source: source, edition: v.edition, reciter: v.id, day: inDays(0), country: country, latest: &is}, w.records, nil, countries); !in {
				return true
			}
		}
	}
	return false
}

func (w *world) emptied(t *testing.T, a *apptest.App) {
	t.Helper()
	withoutTriggers(t, a, `TRUNCATE sources, translators, editions, text_versions, segments, reciters, permission_records, permission_scope, country_blocks, voice_confirmations,
		listening_checks, reciter_surahs, audio_checks CASCADE`)
}

// aWorld is a random catalog in which about a third is offered: in nearly every voice, a few
// things are not as they should be.
func aWorld(r *rand.Rand, demo bool, voices int) *world {
	w := &world{demo: demo, sources: map[uuid.UUID]string{}, disabled: map[string]bool{}, editions: map[uuid.UUID]*anEdition{}}
	rarely := func() bool { return r.IntN(28) == 0 }
	state := func() string {
		if r.IntN(3) == 0 && demo || rarely() {
			return "demo"
		}
		if rarely() {
			return []string{"draft", "disabled"}[r.IntN(2)]
		}
		return "published"
	}
	source := func() uuid.UUID {
		s := uuid.New()
		w.sources[s] = "approved"
		if rarely() {
			w.sources[s] = []string{"proposed", "refused", "withdrawn"}[r.IntN(3)]
		}
		return s
	}
	for _, tag := range []string{"en", "fr", "fa"} {
		w.disabled[tag] = true
		if r.IntN(3) > 0 {
			delete(w.disabled, tag)
		}
	}
	for range voices {
		v := &aVoice{id: uuid.New(), source: source(), kind: "hosted", state: state(), commissioned: r.IntN(3) == 0}
		if r.IntN(3) == 0 {
			v.kind = "streamed"
		}
		texts := []uuid.UUID{{}}
		if r.IntN(4) > 0 {
			v.edition = uuid.New()
			e := &anEdition{source: v.source, state: state(), translatorDisabled: rarely(), language: []string{"en", "fr", "fa", "bn"}[r.IntN(4)]}
			if r.IntN(2) == 0 {
				e.source = source()
			}
			w.editions[v.edition], texts = e, nil
			for n := range 1 + r.IntN(3) {
				x := aText{id: uuid.New(), edition: v.edition, state: "published", released: n, words: map[int16]string{108: "same", 112: fmt.Sprint("words ", r.IntN(2))}, notes: map[int16]string{}}
				if r.IntN(4) == 0 {
					x.notes[108] = "a note"
				}
				if r.IntN(8) == 0 {
					x.state = []string{"draft", "withdrawn", "refused"}[r.IntN(3)]
				}
				w.texts, texts = append(w.texts, x), append(texts, x.id)
			}
		}
		w.voices = append(w.voices, v)
		for use, source := range w.everyUse(v) {
			for n := range 1 + r.IntN(2) {
				p := record{id: uuid.New(), source: source, uses: []string{use}, from: inDays(-r.IntN(3)), onlyLatest: r.IntN(3) == 0, isWithdrawn: rarely()}
				switch r.IntN(9) {
				case 0:
					p.until = inDays(r.IntN(3))
				case 1:
					p.countries = [][]string{{"DE"}, {"DE", "FR"}, {"GB"}}[r.IntN(3)]
					if p.onlyLatest = false; r.IntN(2) == 0 { // everywhere else only with the newest text
						w.records = append(w.records, record{id: uuid.New(), source: source, uses: []string{use}, from: inDays(-1), onlyLatest: true})
					}
				case 2:
					if p.named = true; use == "text_display" || use == "recording" || v.edition != uuid.Nil && r.IntN(2) == 0 && source == w.editions[v.edition].source {
						p.editions = []uuid.UUID{v.edition}
					} else {
						p.reciters = []uuid.UUID{v.id}
					}
				}
				switch r.IntN(60) {
				case 0:
					p.from, p.until = inDays(1), ""
				case 1:
					p.from, p.until = inDays(-9), inDays(-1)
				case 2:
					p.named, p.editions, p.reciters = true, nil, []uuid.UUID{uuid.New()}
				case 3:
					p.uses = []string{"storage"}
				case 4:
					next := p
					next.id, next.follows, next.uses, next.from = uuid.New(), p.id, []string{"recording"}, inDays(r.IntN(2))
					next.until = ""
					w.records = append(w.records, next)
				}
				if n == 0 || r.IntN(2) == 0 {
					w.records = append(w.records, p)
				}
			}
		}
		if !rarely() {
			w.confirmed = append(w.confirmed, statement{v.id, rarely()})
		}
		for _, surah := range []int16{1, 108, 112} {
			s := aSurah{reciter: v.id, text: texts[r.IntN(len(texts))], surah: surah, state: "published", files: fmt.Sprint("files of ", surah)}
			if rarely() {
				s.state = []string{"draft", "withdrawn"}[r.IntN(2)]
			}
			if v.edition != uuid.Nil && rarely() {
				s.text = uuid.Nil
			}
			w.surahs = append(w.surahs, s)
			if !rarely() {
				l := listening{reciter: v.id, text: s.text, surah: surah, files: s.files, isWithdrawn: rarely(), ended: rarely()}
				if rarely() {
					l.files = "others"
				}
				if rarely() {
					l.text = texts[0]
				}
				w.listened = append(w.listened, l)
			}
		}
		blocks := []block{{source: v.source}, {edition: v.edition}, {reciter: v.id}}
		if v.edition != uuid.Nil && w.editions[v.edition].source != v.source {
			blocks = append(blocks, block{source: w.editions[v.edition].source})
		}
		for _, b := range blocks {
			if b != (block{}) && r.IntN(12) == 0 {
				b.country = []string{"DE", "FR", "GB"}[r.IntN(3)]
				w.blocks = append(w.blocks, b)
			}
		}
	}
	return w
}

// everyUse is all that may be needed, also where a demo does without.
func (w *world) everyUse(v *aVoice) map[string]uuid.UUID {
	real := *w
	real.demo = false
	return real.needs(v)
}

// The view and blocked_in against the second version above, over random catalogs of both modes.
func TestWhatIsOfferedAgainstTheContract(t *testing.T) {
	a := apptest.Start(t)
	// Also when it fails half way: a database in the wrong mode would fail every test after this one.
	defer withoutTriggers(t, a, `UPDATE installation SET mode = 'public'`)
	seed := uint64(time.Now().UnixNano())
	t.Logf("seed %d", seed)
	r := rand.New(rand.NewPCG(seed, 2))
	countries := []string{}
	for _, row := range a.Rows(`SELECT unnest(country_codes())`) {
		countries = append(countries, row[0])
	}
	seen := map[string]int{}
	for round := range 6 {
		w := aWorld(r, round%2 == 1, 120)
		w.put(t, a)

		want := map[string]bool{}
		missing := map[string]string{}
		for _, s := range w.surahs {
			v := w.voices[slices.IndexFunc(w.voices, func(v *aVoice) bool { return v.id == s.reciter })]
			no := w.broken(v, s)
			missing[fmt.Sprint(v.id, " ", s.surah)] = strings.Join(no, " ")
			for _, what := range no {
				if seen[what]++; len(no) == 1 {
					seen["only "+what]++
				}
			}
			if len(no) > 0 {
				continue
			}
			isDemo := v.state == "demo" || v.edition != uuid.Nil && w.editions[v.edition].state == "demo"
			want[fmt.Sprint(v.id, " ", s.surah, " ", s.text, " ", !w.disabled[w.languageOf(v)], " ", isDemo)] = true
			seen[fmt.Sprint("offered in demo: ", w.demo, ", is demo: ", isDemo)]++
		}
		got := map[string]bool{}
		for _, row := range a.Rows(`SELECT concat_ws(' ', reciter_id, surah_id, COALESCE(text_version_id, '00000000-0000-0000-0000-000000000000'), selectable::TEXT, is_demo::TEXT) FROM offered_recitation`) {
			got[row[0]] = true
		}
		for x := range want {
			if !got[x] {
				t.Errorf("seed %d: not offered, though every point holds: %s", seed, x)
			}
		}
		for x := range got {
			if !want[x] {
				t.Errorf("seed %d: offered, though the contract says: %s: %s", seed, x, missing[strings.Join(strings.Fields(x)[:2], " ")])
			}
		}
		// And it says why, in the same words.
		for _, row := range a.Rows(`SELECT rs.reciter_id || ' ' || rs.surah_id, array_to_string(ARRAY (SELECT m COLLATE "C" FROM unnest(a.missing || b.missing || CASE WHEN rs.state <> 'published' THEN ARRAY ['surah.published'] END) m ORDER BY 1), ' ')
			FROM reciter_surahs rs JOIN reciters r ON r.id = rs.reciter_id CROSS JOIN LATERAL offer_of_reciter(r.id, r.state, catalog_today()) a
			CROSS JOIN LATERAL offer_of_surah(r.id, rs.surah_id, rs.text_version_id, rs.files_sha256, a.only_latest) b`) {
			if row[1] != missing[row[0]] {
				t.Errorf("seed %d: %s lacks %q, want %q", seed, row[0], row[1], missing[row[0]])
			}
		}
		if len(missing) != len(w.surahs) || a.Count(`SELECT COUNT(*) FROM reciter_surahs`) != len(w.surahs) {
			t.Fatal("this proves nothing")
		}

		if a.Count(`SELECT COUNT(*) WHERE blocked_in(gen_random_uuid(), 'DE')`) != 1 {
			t.Error("a Reciter that there is not is blocked nowhere")
		}
		for _, v := range w.voices {
			blocked := []string{}
			for _, country := range []string{"DE", "FR", "GB", "US", "XX", "de", ""} {
				c := &country
				if country == "" {
					c = nil
				}
				want := w.blockedIn(v, c, countries)
				var got bool
				if err := a.Pool.QueryRow(t.Context(), `SELECT blocked_in($1, $2)`, v.id, c).Scan(&got); err != nil {
					t.Fatal(err)
				}
				if got != want {
					t.Errorf("seed %d: %s blocked in %q: %v, want %v", seed, v.id, country, got, want)
				}
				seen[fmt.Sprint("blocked ", want)]++
				if want && slices.Contains(countries, country) {
					blocked = append(blocked, country)
				}
			}
			var all []string
			if err := a.Pool.QueryRow(t.Context(), `SELECT blocked_countries($1, catalog_today())`, v.id).Scan(&all); err != nil {
				t.Fatal(err)
			}
			named := slices.DeleteFunc(slices.Clone(all), func(c string) bool { return !slices.Contains([]string{"DE", "FR", "GB", "US"}, c) })
			if slices.Sort(blocked); !slices.Equal(named, blocked) || slices.Contains(all, "US") != slices.Contains(all, "JP") {
				t.Errorf("seed %d: %s is blocked in %v, want %v", seed, v.id, all, blocked)
			}
		}
		if t.Failed() {
			return
		}
		w.emptied(t, a)
	}
	for _, x := range []string{
		"offered in demo: false, is demo: false", "offered in demo: true, is demo: false", "offered in demo: true, is demo: true", "blocked true", "blocked false",
		"only reciter.published", "only edition.published", "only translator.enabled", "only text.published", "only text.latest", "source.approval", "edition.source",
		"only permission.text_display", "only permission.recording", "only permission.audio_hosting", "only permission.storage", "only permission.audio_streaming",
		"only voice.confirmation", "only audio.listening", "only surah.published",
	} {
		if seen[x] < 2 {
			t.Logf("seed %d: %q came up %d times", seed, x, seen[x])
		}
	}
	if seen["offered in demo: false, is demo: false"] < 100 || seen["offered in demo: true, is demo: true"] < 50 || seen["blocked true"] < 300 || seen["blocked false"] < 300 {
		t.Errorf("too much of one kind to say anything: %v", seen)
	}
}

// kinds is one Surah that is offered for each kind of voice. The Source of the voice is
// another one than that of the text, and each use has a record of its own.
func kinds(demo bool) (*world, map[string]*aVoice) {
	w := &world{demo: demo, sources: map[uuid.UUID]string{}, disabled: map[string]bool{}, editions: map[uuid.UUID]*anEdition{}}
	voices := map[string]*aVoice{}
	for name, v := range map[string]*aVoice{
		"arabic":       {kind: "hosted"},
		"translation":  {kind: "hosted", edition: uuid.New()},
		"commissioned": {kind: "hosted", edition: uuid.New(), commissioned: true},
		"streamed":     {kind: "streamed", edition: uuid.New()},
		"demo":         {kind: "hosted", edition: uuid.New(), state: "demo"},
	} {
		if v.id, v.source = uuid.New(), uuid.New(); v.state == "" {
			v.state = "published"
		}
		w.sources[v.source] = "approved"
		s := aSurah{reciter: v.id, surah: 112, state: "published", files: "files"}
		if v.edition != uuid.Nil {
			e := &anEdition{source: uuid.New(), language: "en", state: v.state}
			w.sources[e.source], w.editions[v.edition], s.text = "approved", e, uuid.New()
			w.texts = append(w.texts, aText{id: s.text, edition: v.edition, state: "published", released: 1, words: map[int16]string{112: "words"}})
		}
		for use, source := range w.everyUse(v) {
			if name != "demo" {
				w.records = append(w.records, record{id: uuid.New(), source: source, uses: []string{use}, from: inDays(0), until: inDays(0)}) // its first and last day
			}
		}
		if name != "demo" {
			w.confirmed = append(w.confirmed, statement{reciter: v.id})
		}
		if v.commissioned {
			w.listened = append(w.listened, listening{reciter: v.id, text: s.text, surah: 112, files: "files"})
		}
		w.voices, w.surahs, voices[name] = append(w.voices, v), append(w.surahs, s), v
	}
	return w, voices
}

// Every point of the contract is broken alone, in each kind of voice, and mended again.
func TestEachPointAloneEndsAnOffer(t *testing.T) {
	a := apptest.Start(t)
	// Also when it fails half way: a database in the wrong mode would fail every test after this one.
	defer withoutTriggers(t, a, `UPDATE installation SET mode = 'public'`)
	const (
		all          = "arabic translation commissioned streamed demo"
		permitted    = "arabic translation commissioned streamed"
		translations = "translation commissioned streamed demo"
	)
	reciter := func(state string) [2]string {
		return [2]string{`UPDATE reciters SET state = '` + state + `' WHERE id = $1`, `UPDATE reciters SET state = 'WAS' WHERE id = $1`}
	}
	edition := func(state string) [2]string {
		return [2]string{`UPDATE editions e SET state = '` + state + `' FROM reciters r WHERE r.edition_id = e.id AND r.id = $1`, `UPDATE editions e SET state = 'WAS' FROM reciters r WHERE r.edition_id = e.id AND r.id = $1`}
	}
	source := func(state string) [2]string {
		q := `UPDATE sources s SET state = '%s' FROM reciters r WHERE r.source_id = s.id AND r.id = $1`
		return [2]string{fmt.Sprintf(q, state), fmt.Sprintf(q, "approved")}
	}
	ofText := func(state string) [2]string {
		q := `UPDATE sources s SET state = '%s' FROM reciters r JOIN editions e ON e.id = r.edition_id WHERE e.source_id = s.id AND r.id = $1`
		return [2]string{fmt.Sprintf(q, state), fmt.Sprintf(q, "approved")}
	}
	text := func(state string) [2]string {
		q := `UPDATE text_versions v SET state = '%s' FROM reciter_surahs rs WHERE rs.text_version_id = v.id AND rs.reciter_id = $1`
		return [2]string{fmt.Sprintf(q, state), fmt.Sprintf(q, "published")}
	}
	permission := func(use, breaks, mends string) [2]string {
		q := `UPDATE permission_records p SET %s FROM reciters r LEFT JOIN editions e ON e.id = r.edition_id WHERE '` + use + `' = ANY (p.uses) AND p.source_id IN (r.source_id, e.source_id) AND r.id = $1`
		return [2]string{fmt.Sprintf(q, breaks), fmt.Sprintf(q, mends)}
	}
	surah := func(change, back string) [2]string {
		q := `UPDATE reciter_surahs SET %s WHERE reciter_id = $1`
		return [2]string{fmt.Sprintf(q, change), fmt.Sprintf(q, back)}
	}
	type fault struct {
		what  string
		sql   [2]string // breaks, and mends
		kinds string    // for which it ends the offer
	}
	faults := []fault{
		{"the Reciter is a draft", reciter("draft"), all},
		{"the Reciter is disabled", reciter("disabled"), all},
		{"the Edition is a draft", edition("draft"), translations},
		{"the Edition is disabled", edition("disabled"), translations},
		{"the Translator is disabled", [2]string{`UPDATE translators SET is_disabled = TRUE WHERE id = (SELECT edition_id FROM reciters WHERE id = $1)`,
			`UPDATE translators SET is_disabled = FALSE WHERE id = (SELECT edition_id FROM reciters WHERE id = $1)`}, translations},
		{"no text is named", [2]string{`UPDATE reciter_surahs SET text_version_id = NULL WHERE reciter_id = $1`,
			`UPDATE reciter_surahs SET text_version_id = (SELECT v.id FROM text_versions v JOIN reciters r USING (edition_id) WHERE r.id = $1) WHERE reciter_id = $1`}, translations},
		{"a text of another Edition", [2]string{`UPDATE reciter_surahs SET text_version_id = (SELECT v.id FROM text_versions v JOIN reciters r ON r.edition_id <> v.edition_id WHERE r.id = $1 LIMIT 1) WHERE reciter_id = $1`,
			`UPDATE reciter_surahs SET text_version_id = (SELECT v.id FROM text_versions v JOIN reciters r USING (edition_id) WHERE r.id = $1) WHERE reciter_id = $1`}, translations},
		{"the text is a draft", text("draft"), translations},
		{"the text is withdrawn", text("withdrawn"), translations},
		{"the text is refused", text("refused"), translations},
		{"nobody confirmed the voice", [2]string{`UPDATE voice_confirmations SET withdrawn_at = NOW() WHERE reciter_id = $1`, `UPDATE voice_confirmations SET withdrawn_at = NULL WHERE reciter_id = $1`}, permitted},
		{"the listening is withdrawn", [2]string{`UPDATE listening_checks SET withdrawn_at = NOW() WHERE reciter_id = $1`, `UPDATE listening_checks SET withdrawn_at = NULL WHERE reciter_id = $1`}, "commissioned"},
		{"the listening has ended", [2]string{`UPDATE listening_checks SET ended_at = NOW() WHERE reciter_id = $1`, `UPDATE listening_checks SET ended_at = NULL WHERE reciter_id = $1`}, "commissioned"},
		{"the listening was to other files", [2]string{`UPDATE listening_checks SET files_sha256 = 'x' WHERE reciter_id = $1`, `UPDATE listening_checks SET files_sha256 = 'files' WHERE reciter_id = $1`}, "commissioned"},
		{"the listening was to another Surah", [2]string{`UPDATE listening_checks SET surah_id = 111 WHERE reciter_id = $1`, `UPDATE listening_checks SET surah_id = 112 WHERE reciter_id = $1`}, "commissioned"},
		{"the listening was to another text", [2]string{`UPDATE listening_checks SET text_version_id = NULL WHERE reciter_id = $1`,
			`UPDATE listening_checks l SET text_version_id = rs.text_version_id FROM reciter_surahs rs WHERE rs.reciter_id = l.reciter_id AND l.reciter_id = $1`}, "commissioned"},
		{"the Surah is a draft", surah(`state = 'draft'`, `state = 'published'`), all},
		{"the Surah is withdrawn", surah(`state = 'withdrawn', reason = 'r'`, `state = 'published', reason = ''`), all},
		{"the Language is disabled", [2]string{`UPDATE languages SET is_disabled = TRUE WHERE id = (SELECT language_id FROM reciters WHERE id = $1) AND tag <> 'ar'`, `UPDATE languages SET is_disabled = FALSE WHERE $1::UUID IS NOT NULL`}, ""},
	}
	for _, state := range []string{"proposed", "refused", "withdrawn"} {
		faults = append(faults, fault{"the Source of the voice is " + state, source(state), all}, fault{"the Source of the text is " + state, ofText(state), translations})
	}
	for use, of := range map[string]string{
		"text_display": "translation commissioned streamed", "recording": "commissioned", "audio_hosting": "arabic translation commissioned",
		"storage": "arabic translation commissioned", "audio_streaming": "streamed",
	} {
		for what, sql := range map[string][2]string{
			"is withdrawn":       {`withdrawn_at = NOW()`, `withdrawn_at = NULL`},
			"ended yesterday":    {`valid_from = catalog_today() - 9, valid_until = catalog_today() - 1`, `valid_from = catalog_today(), valid_until = catalog_today()`},
			"begins tomorrow":    {`valid_from = catalog_today() + 1, valid_until = NULL`, `valid_from = catalog_today(), valid_until = catalog_today()`},
			"names somebody":     {`whole_source = FALSE`, `whole_source = TRUE`},
			"is for another use": {`uses = '{` + map[bool]string{true: "storage", false: "audio_streaming"}[use == "audio_streaming"] + `}', update_duties = 'was'`, ``},
		} {
			if what == "is for another use" {
				q := `UPDATE permission_records p SET uses = '{%s}', update_duties = '%s' FROM reciters r LEFT JOIN editions e ON e.id = r.edition_id
					WHERE p.source_id IN (r.source_id, e.source_id) AND r.id = $1 AND (p.uses = '{%s}' AND p.update_duties = '%s')`
				other := "recording"
				if use == "recording" {
					other = "text_display"
				}
				faults = append(faults, fault{"the permission for " + use + " " + what, [2]string{fmt.Sprintf(q, other, "was "+use, use, ""), fmt.Sprintf(q, use, "", other, "was "+use)}, of})
				continue
			}
			faults = append(faults, fault{"the permission for " + use + " " + what, permission(use, sql[0], sql[1]), of})
		}
	}
	for _, demo := range []bool{false, true} {
		w, voices := kinds(demo)
		w.put(t, a)
		offered := func(v *aVoice) string {
			row := a.Rows(`SELECT COALESCE((SELECT concat_ws(' ', selectable, is_demo) FROM offered_recitation WHERE reciter_id = '` + v.id.String() + `'), 'no')`)
			return row[0][0]
		}
		others := func(but string) string {
			return a.Rows(`SELECT COUNT(*) || '' FROM offered_recitation WHERE reciter_id <> '` + voices[but].id.String() + `'`)[0][0]
		}
		for name, v := range voices {
			is := map[bool]string{false: "t f", true: "t t"}[name == "demo"]
			if name == "demo" && !demo {
				is = "no" // nothing of a demo leaves the staff pages of a public installation
			}
			if got := offered(v); got != is {
				t.Fatalf("demo %v, %s: %s, want %s", demo, name, got, is)
			}
			if is == "no" {
				continue
			}
			rest := others(name)
			for _, f := range faults {
				touched := strings.HasPrefix(f.what, "the Language") // shared by all translations
				withoutTriggers(t, a, f.sql[0], v.id)
				want := is
				if slices.Contains(strings.Fields(f.kinds), name) {
					want = "no"
				} else if touched && name != "arabic" {
					want = "f" + is[1:]
				}
				if got := offered(v); got != want {
					t.Errorf("demo %v, %s, %s: %s, want %s", demo, name, f.what, got, want)
				}
				if got := others(name); got != rest {
					t.Errorf("demo %v, %s, %s: %s others are offered, not %s", demo, name, f.what, got, rest)
				}
				withoutTriggers(t, a, strings.ReplaceAll(f.sql[1], "WAS", v.state), v.id)
				if got := offered(v); got != is {
					t.Fatalf("demo %v, %s, %s: mended, and %s", demo, name, f.what, got)
				}
			}
		}
		// Published content of a demo installation goes by the same rules as anywhere, and what is in the
		// state demo is gone as soon as the installation is a public one.
		if demo {
			withoutTriggers(t, a, `UPDATE installation SET mode = 'public'`)
			if got := offered(voices["demo"]); got != "no" {
				t.Errorf("a demo in public: %s", got)
			}
		}
		w.emptied(t, a)
	}

	// A text that is not the newest any more, by the words of this Surah (S15).
	w, voices := kinds(false)
	w.put(t, a)
	defer w.emptied(t, a)
	v := voices["translation"]
	newer := uuid.New()
	count := `SELECT COUNT(*) FROM offered_recitation WHERE reciter_id = $1`
	withoutTriggers(t, a, `INSERT INTO text_versions (id, edition_id, state, file_key, file_bytes, file_sha256, retrieved_on, version, released_at, rules, segment_count, passed_at)
		SELECT $1, $2, 'draft', 'k', 1, repeat('a', 64), '2026-01-01', '2', '2026-06-01', 1, 1, NOW()`, newer, v.edition)
	if a.Count(count, v.id) != 1 {
		t.Error("nobody asked for the newest text")
	}
	withoutTriggers(t, a, `UPDATE permission_records SET only_while_text_is_latest = TRUE WHERE uses = '{text_display}'`)
	if a.Count(count, v.id) != 0 {
		t.Error("another text is the newest, and has not even this Surah")
	}
	withoutTriggers(t, a, `INSERT INTO segments SELECT $1, surah_id, ayah_from, ayah_to, raw, notes_raw, runs, notes, spoken, raw_sha256, spoken_sha256, spoken_without_added_sha256
		FROM segments s JOIN text_versions x ON x.id = s.text_version_id WHERE x.edition_id = $2 AND x.id <> $1`, newer, v.edition)
	if a.Count(count, v.id) != 1 {
		t.Error("the newest text has the same words here")
	}
	withoutTriggers(t, a, `UPDATE segments SET notes_raw = 'corrected', raw_sha256 = encode(sha256(convert_to(raw, 'UTF8') || '\x00'::BYTEA || convert_to('corrected', 'UTF8')), 'hex') WHERE text_version_id = $1`, newer)
	if a.Count(count, v.id) != 0 {
		t.Error("the newest text has another note here")
	}
}

// Each column of the tables that the rule stands on. Whoever adds one has to say here
// whether the rule asks for it, and then to look at offer_of_reciter, offer_of_surah and
// blocked_in_on, at the second version above, and at contracts 1.
var askedByTheRule = map[string]string{ // the ones after the bar are not asked
	"installation":        "mode | one_row created_at",
	"languages":           "id is_disabled | tag name_native name_english direction created_at updated_at",
	"sources":             "id state | slug name kind url description criteria reason decided_by decided_at purge_asked_at purged_at created_at updated_at",
	"translators":         "id is_disabled | language_id name bio created_at updated_at",
	"editions":            "id translator_id source_id state | slug title year edition isbn reviser numbering created_at updated_at",
	"permission_records":  "id source_id follows_id uses whole_source worldwide countries valid_from valid_until only_while_text_is_latest withdrawn_at | credit update_duties document_key document_name document_type document_bytes document_sha256 created_by created_at withdrawn_reason withdrawn_by",
	"permission_scope":    "record_id edition_id reciter_id | source_id",
	"country_blocks":      "source_id edition_id reciter_id country | id reason created_by created_at",
	"text_versions":       "id edition_id state released_at passed_at created_at | file_key file_bytes file_sha256 mapping_key retrieved_on version format about rules rows_sha256 problems problem_count segment_count segments_sha256 reason decided_by decided_at checked_at created_by",
	"segments":            "text_version_id surah_id ayah_from ayah_to spoken_sha256 spoken_without_added_sha256 notes_raw | raw runs notes spoken raw_sha256",
	"reciters":            "id language_id source_id edition_id kind commissioned state | slug name style riwayah read_by_a_man reads_added reads_notes reads_bismillah reading_fixed_at read_since created_at updated_at",
	"voice_confirmations": "reciter_id withdrawn_at | id commissioned confirmed_by confirmed_on document_key document_name document_type document_bytes document_sha256 take_keys created_by created_at withdrawn_reason withdrawn_by",
	"listening_checks":    "reciter_id surah_id text_version_id files_sha256 ended_at withdrawn_at | id listened_by is_not_the_narrator listened_to_all created_by created_at withdrawn_reason withdrawn_by",
	"reciter_surahs":      "reciter_id surah_id state text_version_id files_sha256 | audio_check_id bismillah reason decided_by decided_at",
}

func TestEveryColumnOfTheRuleWasThoughtAbout(t *testing.T) {
	a := apptest.Start(t)
	there := map[string][]string{}
	for _, row := range a.Rows(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`) {
		there[row[0]] = append(there[row[0]], row[1])
	}
	for table, names := range askedByTheRule {
		known := strings.Fields(strings.ReplaceAll(names, "|", ""))
		for _, c := range there[table] {
			if !slices.Contains(known, c) {
				t.Errorf("%s.%s is new: does it say something about whether a Surah may be heard? See askedByTheRule", table, c)
			}
		}
		for _, c := range known {
			if !slices.Contains(there[table], c) {
				t.Errorf("%s.%s is gone", table, c)
			}
		}
	}
	// And the rule reads no table that is not in the list.
	var rule strings.Builder
	for _, row := range a.Rows(`SELECT pg_get_viewdef('offered_recitation'::REGCLASS) UNION ALL SELECT prosrc FROM pg_proc WHERE proname = ANY ('{offer_of_reciter, offer_of_surah, uses_to_cover,
		listening_checks_of, permissions_for, permissions_in, text_is_latest, blocked_in, blocked_in_on}')`) {
		rule.WriteString(row[0] + "\n")
	}
	words := strings.FieldsFunc(rule.String(), func(c rune) bool { return c != '_' && (c < 'a' || c > 'z') && (c < '0' || c > '9') })
	for table := range there {
		if _, known := askedByTheRule[table]; !known && table != "offered_recitation" && slices.Contains(words, table) {
			t.Errorf("the rule reads %s, which is not in askedByTheRule", table)
		}
	}
	// As a parameter of the start its source would be "client".
	if jit := a.Rows(`SELECT setting || ' by ' || source FROM pg_settings WHERE name = 'jit'`)[0][0]; jit != "off by session" {
		t.Errorf("jit is %s: the 114 Surahs of a Reciter would take two seconds and not a tenth of one", jit)
	}
	if len(words) < 500 {
		t.Errorf("only %d words of the rule were found", len(words))
	}
}
