//go:build integration

package app_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

func everythingPersonal(a *apptest.App) *personal.All {
	var all *personal.All
	a.Process(fx.Populate(&all))
	return all
}

// Whoever adds a table about people and forgets export and deletion is told here. Besides the
// foreign keys to users it looks at what has none.
func TestEveryPlaceWithPersonalDataIsClaimed(t *testing.T) {
	a := apptest.Start(t)
	claimed := map[string]personal.Fate{}
	for _, p := range everythingPersonal(a).Places() {
		name := p.Table + "." + p.Column
		if _, twice := claimed[name]; twice {
			t.Errorf("%s is claimed twice", name)
		}
		claimed[name] = p.Fate
		if a.Count(`SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`, p.Table, p.Column) != 1 {
			t.Errorf("%s is claimed and does not exist", name)
		}
	}

	keys := a.Rows(`SELECT c.conrelid::REGCLASS::TEXT, a.attname::TEXT, c.confdeltype::TEXT
		FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
		WHERE c.contype = 'f' AND c.confrelid = 'users'::REGCLASS`)
	if len(keys) < 7 {
		t.Fatalf("only %d foreign keys to users were found", len(keys))
	}
	onDelete := map[personal.Fate]string{personal.Goes: "c", personal.Stays: "n"}
	for _, k := range keys {
		name := k[0] + "." + k[1]
		fate, ok := claimed[name]
		if !ok {
			t.Errorf("%s refers to users, and no module claims it: see internal/personal", name)
		} else if onDelete[fate] != k[2] {
			t.Errorf("%s %s with the person, and its ON DELETE is %q", name, fate, k[2])
		}
	}

	// What no key can tell: ids that refer to nothing the database knows, columns that sound like
	// a person, and whatever may stand in JSON. Each is claimed, or somebody has said why not.
	seen := map[string]bool{}
	for _, c := range a.Rows(`SELECT c.table_name || '.' || c.column_name FROM information_schema.columns c
		JOIN information_schema.tables t USING (table_schema, table_name)
		WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.table_name NOT LIKE 'river%'
		  AND NOT (c.column_name = 'id' AND c.table_name <> 'users')
		  AND (c.udt_name IN ('citext', 'json', 'jsonb')
		    OR c.udt_name IN ('uuid', '_uuid') AND NOT EXISTS (
		        SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
		        WHERE k.contype = 'f' AND k.conrelid = c.table_name::REGCLASS AND a.attname = c.column_name)
		    OR c.column_name ~ '(owner|author|creator|email|name|address|phone|contact|user|person|people|actor|_by$)')`) {
		seen[c[0]] = true
		_, isClaimed := claimed[c[0]]
		reason := nobody[c[0]]
		switch {
		case !isClaimed && reason == "":
			t.Errorf("%s may be about people: a module claims it (internal/personal), or it goes into the list below with the reason why it is not", c[0])
		case isClaimed && reason != "":
			t.Errorf("%s is claimed, and in the list of what is about nobody", c[0])
		}
	}
	for c := range nobody {
		if !seen[c] {
			t.Errorf("%s is in the list of what is about nobody, and is not there any more", c)
		}
	}
}

// nobody are the columns that look as if they were about people and are not.
var nobody = map[string]string{
	"audit_log.actor_kind":              "a person, the command line or the system",
	"notifications.actor_count":         "a number",
	"arabic_sources.name":               "of a text",
	"reciters.name":                     "a published voice, as its Source names it",
	"voice_confirmations.confirmed_by":  "who signed for a publisher, as the letter names them: the proof itself, which stays (SRC-6)",
	"voice_confirmations.document_name": "a file that a publisher sent",
	"listening_checks.listened_by":      "who listened, by name: the proof itself, which stays (SRC-15). The account is listening_checks.created_by",
	"audio_uploads.batch_id":            "ties the files of one request together",
	"audio_uploads.measures":            "numbers that a program measured",
	"permission_records.document_name":  "a file that a publisher sent",
	"languages.name_english":            "of a language",
	"languages.name_native":             "of a language",
	"offer_listeners.name":              "a part of the program",
	"groups.name":                       "of a group of staff, chosen by staff",
	"permissions.name":                  "of a permission",
	"sajdah_notes.not_counted_by":       "schools of law",
	"sources.name":                      "of a publisher",
	"text_versions.about":               "what a publisher's file says of itself",
	"text_versions.problems":            "places in a file of a publisher",
	"import_checks.details":             "places in a text of a publisher, and that text",
	"import_checks.answer":              "what a text of a publisher means; who said so is import_checks.answered_by",
	"segments.runs":                     "a text of a publisher",
	"segments.notes":                    "a text of a publisher",
	"surahs.name":                       "of a Surah",
	"surahs.name_arabic":                "of a Surah",
	"translators.name":                  "of a published work, as its Source prints it",
	"bookmark_categories.name":          "what somebody chose; the row is theirs and goes with bookmark_categories.user_id",
	"refresh_sessions.family_id":        "ties the sessions of one sign-in together; goes with refresh_sessions.user_id",
	"refresh_sessions.user_agent":       "the browser; goes with refresh_sessions.user_id",
	"notification_preferences.email":    "yes or no; goes with notification_preferences.user_id",
	"users.email_verified_at":           "a time; goes with users.id",
}

// tables are all of ours.
func tables(a *apptest.App) []string {
	var names []string
	for _, r := range a.Rows(`SELECT table_name::TEXT FROM information_schema.tables
		WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT LIKE 'river%'`) {
		names = append(names, r[0])
	}
	return names
}

// traces counts the rows of each table in which a text stands anywhere.
func traces(a *apptest.App, text string) map[string]int {
	found := map[string]int{}
	for _, table := range tables(a) {
		if n := a.Count(fmt.Sprintf(`SELECT COUNT(*) FROM %s t WHERE to_jsonb(t)::TEXT ILIKE '%%' || $1 || '%%'`, table), text); n > 0 {
			found[table] = n
		}
	}
	return found
}

// leaveTraces makes somebody whom every table knows.
func leaveTraces(t *testing.T, a *apptest.App, address string) (*apptest.Browser, uuid.UUID) {
	t.Helper()
	b := a.SignUp(address, password)
	b.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": address})
	a.Mail.Token(t, address)
	b.Send(202, "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": "new-" + address})
	name, _, _ := strings.Cut(address, "@")
	a.Grant(address, "staff of "+name, "group:create", "group:view")
	b.Send(200, "GET", "/v1/admin/groups", nil)
	b.Send(201, "POST", "/v1/admin/groups", fields{"name": "made by " + name})
	mark(b, 2, 255, fields{"note_md": "a note of " + name, "category_ids": []string{category(b, "sorted by "+name)}})
	id := uuid.MustParse(b.Send(200, "GET", "/v1/me", nil)["id"].(string))
	b.Send(204, "PUT", sharedEmails, fields{"email": false})
	// Somebody else has received something from this person, and this person something as well.
	a.Exec(`INSERT INTO users (email, name, password_hash) VALUES ('friend-of-' || $1, 'Friend', 'x')`, name)
	a.Exec(`INSERT INTO notifications (recipient_user_id, type, entity_type, entity_id, actor_user_id, actors)
		SELECT CASE WHEN mine THEN $1 ELSE f.id END, 'playlist_shared_to_you', 'playlist', gen_random_uuid(),
		       CASE WHEN mine THEN f.id ELSE $1 END, ARRAY[CASE WHEN mine THEN f.id ELSE $1 END]
		FROM users f, unnest(ARRAY[TRUE, FALSE]) mine WHERE f.email = 'friend-of-' || $2::TEXT`, id, name)
	a.Exec(`INSERT INTO audit_log (actor_kind, action, subject_type, subject_id, changes)
		VALUES ('cli', 'group_membership.add', 'user', $1::UUID, jsonb_build_object('group_id', gen_random_uuid(), 'name', $2::TEXT, 'of', $1::UUID))`, id, name)
	a.Exec(`WITH s AS (INSERT INTO sources (slug, name, kind, url, state, reason, decided_by, decided_at)
		    VALUES ('of-' || $2::TEXT, 'Press', 'publisher', 'https://x.test', 'refused', 'no', $1, NOW()) RETURNING id),
		b AS (INSERT INTO country_blocks (source_id, country, reason, created_by) SELECT id, 'FR', 'a law', $1 FROM s)
		INSERT INTO permission_records (source_id, uses, whole_source, worldwide, countries, valid_from, credit, update_duties, only_while_text_is_latest,
			document_key, document_name, document_type, document_bytes, document_sha256, created_by, withdrawn_at, withdrawn_reason, withdrawn_by)
		SELECT id, '{text_display}', TRUE, TRUE, '{}', CURRENT_DATE, 'Press', '', FALSE, 'k', 'letter.pdf', 'application/pdf', 1, repeat('0', 64), $1, NOW(), 'over', $1 FROM s`, id, name)
	// Triggers off: how such a version comes about is not the point here.
	for _, sql := range []string{
		`WITH t AS (INSERT INTO translators (language_id, name) SELECT id, 'Translator of ' || $2::TEXT FROM languages ORDER BY tag LIMIT 1 RETURNING id),
			e AS (INSERT INTO editions (slug, translator_id, source_id, title) SELECT 'of-' || $2::TEXT, t.id, s.id, 'T' FROM t, sources s WHERE s.slug = 'of-' || $2::TEXT RETURNING id)
			INSERT INTO text_versions (edition_id, state, file_key, file_bytes, file_sha256, retrieved_on, version, reason, created_by, decided_by, decided_at)
			SELECT id, 'refused', 'k', 1, repeat('0', 64), CURRENT_DATE, 'of ' || $2::TEXT, 'no', $1, $1, NOW() FROM e`,
		`INSERT INTO import_checks (text_version_id, position, kind, pattern, details, answer, reason, answered_by, answered_at)
			SELECT id, 1, 'copy', '', '{}', '{}', 'r', $1, NOW() FROM text_versions WHERE version = 'of ' || $2::TEXT`,
		`INSERT INTO surah_comparisons (text_version_id, surah_id, ayahs, verdict, compared_with, compared_by, compared_at)
			SELECT id, 1, '{1,2,7}', 'same', 'the book', $1, NOW() FROM text_versions WHERE version = 'of ' || $2::TEXT`,
		`WITH r AS (INSERT INTO reciters (slug, name, language_id, source_id, edition_id, kind, commissioned, reads_added, reads_notes, reads_bismillah)
				SELECT e.slug, 'Voice of ' || $2::TEXT, t.language_id, e.source_id, e.id, 'hosted', FALSE, FALSE, FALSE, FALSE FROM editions e JOIN translators t ON t.id = e.translator_id WHERE e.slug = 'of-' || $2::TEXT RETURNING id),
			u AS (INSERT INTO audio_uploads (batch_id, reciter_id, surah_id, ayah_from, ayah_to, object_key, bytes, sha256, evidence, evidence_note, text_sha256, created_by)
				SELECT gen_random_uuid(), id, 1, 1, 1, 'audio/' || id || '/' || repeat('0', 64) || '.mp3', 1, repeat('0', 64), '', '', '', $1 FROM r),
			v AS (INSERT INTO voice_confirmations (reciter_id, commissioned, confirmed_by, confirmed_on, document_key, document_name, document_type, document_bytes, document_sha256, take_keys,
				created_by, withdrawn_at, withdrawn_reason, withdrawn_by) SELECT id, FALSE, 'Press', CURRENT_DATE, 'k', 'letter.pdf', 'application/pdf', 1, repeat('0', 64), '{}', $1, NOW(), 'over', $1 FROM r)
			INSERT INTO listening_checks (reciter_id, surah_id, listened_by, is_not_the_narrator, listened_to_all, files_sha256, created_by, withdrawn_at, withdrawn_reason, withdrawn_by)
				SELECT id, 1, 'somebody', TRUE, TRUE, '', $1, NOW(), 'over', $1 FROM r`,
	} {
		withoutTriggers(t, a, sql, id, name)
	}
	a.Exec(`INSERT INTO notification_emails (user_id, type, job_id, claimed_at) VALUES ($1, 'playlist_shared_to_you', 1, NOW())`, id)
	a.Exec(`INSERT INTO notification_unsubscribes (token_hash, user_id, type) VALUES ('hash of ' || $2::TEXT, $1, 'playlist_shared_to_you')`, id, name)
	return b, id
}

// PRV-5: after the deletion no table knows the person, and nothing of anybody else is gone.
func TestErasingAPerson(t *testing.T) {
	a := startWithText(t)
	amina, id := leaveTraces(t, a, "amina@b.test")
	yusuf, other := leaveTraces(t, a, "yusuf@b.test")
	all := everythingPersonal(a)

	before := traces(a, id.String())
	for table, n := range traces(a, "amina@b.test") {
		before[table] += n
	}
	for _, p := range all.Places() {
		if before[p.Table] == 0 {
			t.Errorf("leaveTraces leaves none in %s, so this test proves nothing about it", p.Table)
		}
	}
	yusufBefore, log := traces(a, other.String()), a.Count(`SELECT COUNT(*) FROM audit_log`)

	erase := func() error {
		return db.InTx(t.Context(), a.Pool, func(tx db.Tx) error { return all.Erase(t.Context(), tx, id) })
	}
	if err := erase(); err != nil {
		t.Fatal(err)
	}
	for _, trace := range []string{id.String(), "amina@b.test"} {
		if left := traces(a, trace); len(left) != 0 {
			t.Errorf("%q still stands in %v", trace, left)
		}
	}
	if after := traces(a, other.String()); fmt.Sprint(after) != fmt.Sprint(yusufBefore) {
		t.Errorf("of somebody else there was %v and is %v", yusufBefore, after)
	}
	if n := a.Count(`SELECT COUNT(*) FROM notifications WHERE actor_user_id IS NULL AND actors = ARRAY['00000000-0000-0000-0000-000000000000'::UUID]`); n != 1 {
		t.Errorf("%d notifications from nobody at the friend, want 1", n)
	}
	if n := a.Count(`SELECT COUNT(*) FROM audit_log`); n != log {
		t.Errorf("the audit log had %d rows and has %d", log, n)
	}
	// S76: what was done stays, and not to whom. The log of Yusuf is as it was.
	if got := fmt.Sprint(a.Rows(`SELECT (subject_id IS NULL)::TEXT, (changes ? 'group_id')::TEXT, (changes ->> 'name') FROM audit_log WHERE action = 'group_membership.add' AND actor_kind = 'cli' AND changes ->> 'name' IS NOT NULL`)); got != "[[false true yusuf]]" {
		t.Errorf("%s", got)
	}
	if n := a.Count(`SELECT COUNT(*) FROM audit_log WHERE subject_type = 'user' AND subject_id IS NULL AND changes ? 'group_id' AND (SELECT COUNT(*) FROM jsonb_object_keys(changes)) = 1`); n < 1 {
		t.Error("the row does not say any more what was done")
	}
	a.Exec(`INSERT INTO audit_log (actor_kind, action, subject_type, subject_id) VALUES ('cli', 'source.purge', 'source', gen_random_uuid())`)
	for _, change := range []string{
		`UPDATE audit_log SET subject_id = NULL WHERE subject_type = 'source'`,
		`UPDATE audit_log SET subject_id = NULL WHERE changes ->> 'name' = 'yusuf'`, // and leaves the name
		`UPDATE audit_log SET subject_id = NULL WHERE subject_type = 'group' AND subject_id IS NOT NULL`,
		`UPDATE audit_log SET subject_id = gen_random_uuid() WHERE subject_type = 'user'`,
	} {
		if _, err := a.Pool.Exec(t.Context(), change); err == nil || !strings.Contains(err.Error(), "append-only") {
			t.Errorf("%s: %v", change, err)
		}
	}
	if err := erase(); err != nil {
		t.Errorf("a job that runs twice: %v", err)
	}
	amina.Send(404, "GET", "/v1/me", nil)
	yusuf.Send(200, "GET", "/v1/me", nil)
}

// Each module deletes its own rows. Without this test ON DELETE CASCADE would hide that one
// forgot some.
func TestErasingDoesNotLeanOnTheForeignKeys(t *testing.T) {
	a := startWithText(t)
	_, id := leaveTraces(t, a, "amina@b.test")
	all := everythingPersonal(a)
	err := db.InTx(t.Context(), a.Pool, func(tx db.Tx) error {
		// The triggers that carry out ON DELETE are off for this transaction.
		if _, err := tx.Pgx.Exec(t.Context(), `SET LOCAL session_replication_role = replica`); err != nil {
			return err
		}
		return all.Erase(t.Context(), tx, id)
	})
	if err != nil {
		t.Fatal(err)
	}
	if left := traces(a, id.String()); len(left) != 0 {
		t.Errorf("left to ON DELETE: %v", left)
	}
}

// PRV-2: what somebody gets is their own, and holds no hash and no token.
func TestExportingAPerson(t *testing.T) {
	a := startWithText(t)
	_, id := leaveTraces(t, a, "amina@b.test")
	all := everythingPersonal(a)
	a.StartWorker() // the line above has stopped it
	export := func() (map[string]any, []byte) {
		out, err := all.Export(t.Context(), id)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := json.Marshal(out)
		if err != nil {
			t.Fatal(err)
		}
		return out, raw
	}
	_, alone := export()
	yusuf, _ := leaveTraces(t, a, "yusuf@b.test")
	yusuf.Refused(401, "invalid_credentials", "POST", "/v1/auth/login", fields{"email": "yusuf@b.test", "password": "wrong password"})
	out, raw := export()
	if string(raw) != string(alone) {
		t.Errorf("another person changes what she gets, from\n%s\nto\n%s", alone, raw)
	}
	var parts []string
	for name := range out {
		parts = append(parts, name)
	}
	slices.Sort(parts)
	if want := []string{"account", "bookmarks", "groups", "notifications", "sign_in"}; !slices.Equal(parts, want) {
		t.Errorf("parts %v, want %v", parts, want)
	}
	for _, needed := range []string{`"email":"amina@b.test"`, `"name":"Amina"`, "privacy", "staff of amina", "new-amina@b.test", "signed_in_at", "succeeded",
		"a note of amina", "sorted by amina", `"ayah":255`, `"actors":[{"name":"Friend"}]`, `"email":false`} {
		if !strings.Contains(string(raw), needed) {
			t.Errorf("no %s in %s", needed, raw)
		}
	}
	secrets := a.Rows(`SELECT password_hash FROM users UNION ALL SELECT token_hash FROM refresh_sessions
		UNION ALL SELECT token_hash FROM password_reset_tokens UNION ALL SELECT token_hash FROM email_verification_tokens
		UNION ALL SELECT new_token_hash FROM email_changes UNION ALL SELECT token_hash FROM notification_unsubscribes`)
	for _, never := range append([]string{"yusuf", "hash"}, slices.Concat(secrets...)...) {
		if strings.Contains(string(raw), never) {
			t.Errorf("%q in %s", never, raw)
		}
	}
}
