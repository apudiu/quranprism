//go:build integration

package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/riverqueue/river"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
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
	// What passes has no key, or it could not stay when the person goes.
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

// Whoever adds a column to the rows of a person, or a text to any other table, is told here:
// the copy (PRV-1) would lack the one, and the erasing would miss the other.
func TestEveryNewColumnIsLookedAt(t *testing.T) {
	a := apptest.Start(t)
	theirs, claimed := map[string]bool{}, map[string]bool{}
	for _, p := range everythingPersonal(a).Places() {
		claimed[p.Table+"."+p.Column] = true
		if p.Fate != personal.Stays {
			theirs[p.Table] = true
		}
	}
	there, looked := map[string]bool{}, map[string]bool{}
	for _, list := range []map[string]string{inTheCopy, notInTheCopy, aboutThings} {
		for table, columns := range list {
			columns, _, _ = strings.Cut(columns, ":")
			for _, c := range strings.Fields(columns) {
				looked[table+"."+c] = true
			}
		}
	}
	for _, c := range a.Rows(`SELECT c.table_name::TEXT, c.column_name::TEXT, (c.udt_name IN ('text', 'varchar', 'bpchar', 'citext', '_text', '_citext', '_varchar', 'json', 'jsonb', 'inet', 'bytea'))::TEXT
		FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
		WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.table_name NOT LIKE 'river%'`) {
		name := c[0] + "." + c[1]
		there[name] = true
		switch {
		case looked[name]:
		case theirs[c[0]]:
			t.Errorf("%s is new in the rows of a person. Put it into the copy and into inTheCopy, or into notInTheCopy with the reason", name)
		case c[2] == "true" && !claimed[name] && nobody[name] == "":
			t.Errorf("%s is a new text. If it can be about somebody, a module claims it (internal/personal); if not, it goes into aboutThings", name)
		}
	}
	for name := range looked {
		if !there[name] {
			t.Errorf("%s is in a list, and is not there any more", name)
		}
	}
}

// inTheCopy and notInTheCopy are all columns of the tables whose rows go with the person. Why
// something is not in the copy stands behind the colon.
var inTheCopy = map[string]string{
	"users":                    "id email name avatar_url ui_language email_verified_at is_disabled deletion_requested_at created_at",
	"consents":                 "kind version given_at",
	"refresh_sessions":         "user_agent created_at",
	"login_attempts":           "email succeeded created_at",
	"email_changes":            "new_email",
	"group_user":               "group_id",
	"bookmarks":                "surah_id ayah_number note_md created_at updated_at",
	"bookmark_categories":      "id name created_at",
	"bookmark_category_link":   "category_id",
	"notifications":            "id type entity_type entity_id actor_user_id actor_count actors data seen_at read_at created_at updated_at",
	"notification_preferences": "type email",
	"data_exports":             "state requested_at ready_at",
}

var notInTheCopy = map[string]string{
	"users":                     "password_hash updated_at deleted_at: a secret; when the row was written; set for nobody who is there",
	"consents":                  "id user_id: whose it is stands above everything",
	"refresh_sessions":          "id user_id token_hash family_id expires_at revoked_at rotated_at last_used_at: secrets, and how a session goes on; the copy has one line for each sign-in",
	"login_attempts":            "id user_id: as above",
	"email_changes":             "user_id old_token_hash new_token_hash expires_at created_at: secrets, for a day",
	"email_verification_tokens": "id user_id token_hash expires_at used_at created_at: secrets, for a day",
	"password_reset_tokens":     "id user_id token_hash expires_at used_at created_at: secrets, for an hour",
	"group_user":                "user_id created_at: the copy names the groups of now",
	"bookmarks":                 "id user_id: the Ayah says which",
	"bookmark_categories":       "user_id: as above",
	"bookmark_category_link":    "bookmark_id user_id: the category stands with the bookmark",
	"notifications":             "recipient_user_id: as above",
	"notification_preferences":  "user_id updated_at: as above",
	"notification_emails":       "user_id type job_id claimed_at sent_at: when we may write again, for a week",
	"notification_unsubscribes": "token_hash user_id type created_at: secrets",
	"audio_openings":            "file_id user_id what opened_at: which files a member of staff opened for their work, for 30 days; the copy has none of what staff did",
	"data_exports":              "id user_id expires_at bytes object_key: where the file lies",
	"erasures":                  "id user_id email ui_language export_ids erased_at: whoever stands here has no account any more",
}

// aboutThings are the texts of all other tables. None is about a user of ours, or it is claimed.
// What only sounds as if it were stands in nobody, with its reason.
var aboutThings = map[string]string{
	"arabic_sources":      "version url license notice lines_sha256 data_file_sha256 findings words_sha256",
	"audio_checks":        "files_sha256 bismillah",
	"audio_clearings":     "finding about reason",
	"audio_files":         "kind object_key url sha256 findings evidence evidence_note text_sha256",
	"audio_uploads":       "object_key sha256 evidence evidence_note text_sha256 state problem_code problem",
	"audit_log":           "action subject_type",
	"ayahs":               "text sha256",
	"blocks_seen":         "countries",
	"country_blocks":      "country reason",
	"editions":            "slug title edition isbn reviser numbering state",
	"groups":              "description",
	"import_checks":       "kind pattern reason",
	"installation":        "mode",
	"languages":           "tag direction",
	"listening_checks":    "files_sha256 withdrawn_reason",
	"offer_endings":       "countries reasons",
	"permission_records":  "uses countries credit update_duties document_key document_type document_sha256 withdrawn_reason",
	"permissions":         "subject action description",
	"reciter_surahs":      "state files_sha256 bismillah reason",
	"reciters":            "slug kind style riwayah state",
	"segments":            "raw notes_raw spoken raw_sha256 spoken_sha256 spoken_without_added_sha256",
	"sources":             "slug kind url description state criteria reason",
	"surah_comparisons":   "verdict compared_with",
	"surah_meanings":      "language meaning",
	"surahs":              "revelation_place bismillah",
	"text_versions":       "state file_key file_sha256 mapping_key version format rows_sha256 segments_sha256 reason",
	"translators":         "bio",
	"voice_confirmations": "document_key document_type document_sha256 take_keys withdrawn_reason",
}

// nobody are the columns that look as if they were about people and are not.
var nobody = map[string]string{
	"audit_log.actor_kind":              "a person, the command line or the system",
	"notifications.actor_count":         "a number",
	"arabic_sources.name":               "of a text",
	"reciters.name":                     "a published voice, as its Source names it",
	"voice_confirmations.document_name": "a file that a publisher sent",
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

// What leads to a person outside of our tables. Whoever adds a job, or gives a module the store,
// Redis or NATS, is told here, and says how that goes when the person does.
func TestEveryOtherPlaceWithPersonalDataIsClaimed(t *testing.T) {
	a := apptest.Start(t)
	workers := river.NewWorkers()
	a.Process(fx.Invoke(func(in struct {
		fx.In
		Jobs []queue.Jobs `group:"jobs"`
	}) {
		for _, j := range in.Jobs {
			j.Register(workers)
		}
	}))
	told := map[string]bool{}
	for _, kind := range reflect.ValueOf(workers).Elem().FieldByName("workersMap").Seq2() {
		args := kind.FieldByName("jobArgs").Elem().Type()
		for i := range args.NumField() {
			f := args.Field(i)
			told[args.PkgPath()[strings.LastIndex(args.PkgPath(), "/")+1:]+"."+args.Name()+"."+f.Name] = true
		}
	}
	everyOne(t, "argument of a job", told, inJobs)

	uses := map[string]bool{}
	for path, source := range goFiles(t, "../modules") {
		for _, what := range []string{"platform/storage", "platform/pubsub", "platform/cache", "go-redis"} {
			if strings.Contains(source, what+`"`) || strings.Contains(source, what+`/v9"`) {
				uses[strings.Split(path, "/")[2]+" "+what] = true
			}
		}
	}
	everyOne(t, "module that keeps something elsewhere", uses, elsewhere)
}

// inJobs: queue.Forget finds a job by an id or the address in its arguments.
var inJobs = map[string]string{
	"auth.linkArgs.Link":                   "which mail",
	"auth.linkArgs.Email":                  "found by the address",
	"catalog.TextImportArgs.TextVersionID": "of a text",
	"catalog.TextImportArgs.Step":          "a word of ours",
	"catalog.PurgeFilesArgs.SourceID":      "of a publisher",
	"recitation.MeasureArgs.UploadID":      "of a recording",
	"recitation.OffersArgs.Slot":           "a time, about nobody",
	"notify.emailArgs.NotificationID":      "leads to nothing once the notification is gone",
	"privacy.exportArgs.ExportID":          "found by the id of the copy",
	"privacy.removeArgs.ExportID":          "found by the id of the copy",
	"privacy.finishArgs.ErasureID":         "goes with the erasure",
	"privacy.mailArgs.Mail":                "which mail",
	"privacy.mailArgs.UserID":              "found by the id",
}

// elsewhere: what is counted in Redis goes through the Guard, whose Forget knows each PersonLimit.
var elsewhere = map[string]string{
	"catalog platform/storage":    "files of publishers, under ids of Sources and texts",
	"recitation platform/storage": "recordings and letters, under ids of Reciters and Sources",
	"staff platform/storage":      "takes and hands out the files of the two above, and names none",
	"privacy platform/storage":    "copies of data below exports/, which an erasure removes",
}

// everyOne: both name the same things, and each has its reason.
func everyOne(t *testing.T, what string, found map[string]bool, reasons map[string]string) {
	t.Helper()
	for name := range found {
		if reasons[name] == "" {
			t.Errorf("%s: a new %s. Say in the list what becomes of it when a person is erased", name, what)
		}
	}
	for name := range reasons {
		if !found[name] {
			t.Errorf("%s is in the list, and there is no such %s any more", name, what)
		}
	}
}

func goFiles(t *testing.T, root string) map[string]string {
	t.Helper()
	files := map[string]string{}
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		raw, err := os.ReadFile(path)
		files[path] = string(raw)
		return err
	})
	if err != nil || len(files) < 20 {
		t.Fatalf("%d files: %v", len(files), err)
	}
	return files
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
	a.Grant(address, "staff of "+name, "group:create", "group:view", "source:view", "source:create", "source:update", "source:approve")
	b.Send(200, "GET", "/v1/admin/groups", nil)
	b.Send(201, "POST", "/v1/admin/groups", fields{"name": "made by " + name})
	b.Send(200, "POST", "/v1/admin/sources/"+newSource(b, "seen-by-"+name)+"/approve", fields{"criteria": met, "reason": "It has issued the work since 1990."})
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
				SELECT gen_random_uuid(), id, 1, 1, 1, 'audio/' || id || '/' || repeat('0', 64) || '.mp3', 1, repeat('0', 64), '', '', '', $1 FROM r RETURNING id, reciter_id, object_key, sha256),
			v AS (INSERT INTO voice_confirmations (reciter_id, commissioned, confirmed_by, confirmed_on, document_key, document_name, document_type, document_bytes, document_sha256, take_keys,
				created_by, withdrawn_at, withdrawn_reason, withdrawn_by) SELECT id, FALSE, 'Press', CURRENT_DATE, 'k', 'letter.pdf', 'application/pdf', 1, repeat('0', 64), '{}', $1, NOW(), 'over', $1 FROM r),
			f AS (INSERT INTO audio_files (reciter_id, kind, surah_id, ayah_from, ayah_to, upload_id, object_key, sha256, bytes, duration_ms, loudness_lufs, true_peak_db, bit_rate, sample_rate, channels,
					silence_start_ms, silence_end_ms, silence_inside_ms, full_scale_samples, noise_db, abrupt_end, tag_bytes, stray_bytes, findings, evidence, evidence_note, text_sha256, is_current)
				SELECT reciter_id, 'hosted', 1, 1, 1, id, object_key, sha256, 1, 1000, -18, -3, 128000, 44100, 1, 0, 0, 0, 0, -60, FALSE, 0, 0, '{cover}', '', '', '', TRUE FROM u RETURNING id),
			c AS (INSERT INTO audio_clearings (file_id, finding, about, reason, created_by) SELECT id, 'cover', '{}', 'theirs', $1 FROM f),
			o AS (INSERT INTO audio_openings (file_id, user_id, what) SELECT id, $1, 'cover' FROM f),
			l AS (INSERT INTO listening_checks (reciter_id, surah_id, listened_by, is_not_the_narrator, listened_to_all, files_sha256, created_by, withdrawn_at, withdrawn_reason, withdrawn_by)
				SELECT id, 1, 'somebody', TRUE, TRUE, '', $1, NOW(), 'over', $1 FROM r RETURNING id, reciter_id),
			k AS (INSERT INTO audio_checks (reciter_id, surah_id, files_sha256, listening_check_id, created_by) SELECT reciter_id, 1, '', id, $1 FROM l RETURNING id, reciter_id)
			INSERT INTO reciter_surahs (reciter_id, surah_id, state, files_sha256, audio_check_id, reason, decided_by) SELECT reciter_id, 1, 'withdrawn', '', id, 'over', $1 FROM k`,
	} {
		withoutTriggers(t, a, sql, id, name)
	}
	a.Exec(`INSERT INTO notification_emails (user_id, type, job_id, claimed_at) VALUES ($1, 'playlist_shared_to_you', 1, NOW())`, id)
	a.Exec(`INSERT INTO notification_unsubscribes (token_hash, user_id, type) VALUES ('hash of ' || $2::TEXT, $1, 'playlist_shared_to_you')`, id, name)
	a.Exec(`INSERT INTO data_exports (user_id, state, requested_at) VALUES ($1, 'failed', NOW())`, id)
	a.Exec(`INSERT INTO login_attempts (email, succeeded, user_id) VALUES ('before-' || $2::TEXT, FALSE, $1)`, id, name)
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
		if before[p.Table] == 0 && p.Fate != personal.Passes { // those come with the erasing: privacy_integration_test.go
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
	// What she did as staff stays too. The entry names her a second time, as who decided.
	if n := a.Count(`SELECT COUNT(*) FROM audit_log WHERE action LIKE 'source.%' AND actor_user_id IS NULL AND changes::TEXT LIKE '%00000000-0000-0000-0000-000000000000%'`); n != 1 {
		t.Errorf("%d entries about what she decided, by nobody", n)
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

// S92: the name of a member of staff goes with the account, wherever a proof or its entry in the
// log has it. The proof counts as before, and nothing else about it can be changed that way.
func TestAProofForgetsWhichMemberOfStaffItWas(t *testing.T) {
	s := atStudio(t)
	a := s.a
	id := s.Send(200, "GET", "/v1/me", nil)["id"].(string)
	person := uuid.MustParse(id)
	a.Exec(`UPDATE users SET name = 'Amina Example' WHERE id = $1`, id)
	boss := a.SignUp("boss@b.test", password)
	a.Grant("boss@b.test", "Others", append(slices.Clone(recitationPermissions), "source:view", "source:update")...)
	a.Exec(`UPDATE users SET name = 'Boss Example' WHERE email = 'boss@b.test'`)

	namesake := a.SignUp("another-amina@b.test", password)
	a.Grant("another-amina@b.test", "Others too", append(slices.Clone(recitationPermissions), "source:view", "source:update")...)
	a.Exec(`UPDATE users SET name = 'Amina Example' WHERE email = 'another-amina@b.test'`)

	v1 := s.text("1.0.0", "2026-05-01", recited())
	fr := s.reciter("a-voice", nil)
	for n, at := range [][2]int{{1, 1}, {2, 2}, {3, 4}} {
		s.takes(fr, 112, at[0], at[1], stated(v1), tone(t, n+1))
	}
	files := s.surah(fr, 112, "")["files_sha256"]
	doc := s.Upload(201, "/v1/admin/sources/"+s.source+"/permission-documents", letter)["document"]
	listens := func(b *apptest.Browser, name string) string {
		return b.Send(201, "POST", "/v1/admin/reciters/"+fr+"/listening-checks", fields{
			"surah": 112, "text_version_id": v1, "files_sha256": files, "listened_by": name, "is_not_the_narrator": true, "listened_to_all": true})["id"].(string)
	}
	confirms := func(b *apptest.Browser, reciter, name string) string {
		return b.Send(201, "POST", "/v1/admin/reciters/"+reciter+"/voice-confirmations", fields{
			"confirmed_by": name, "confirmed_on": inDays(-3), "document": doc, "document_name": "Letter.pdf"})["id"].(string)
	}
	checks := map[string]string{
		listens(s.Browser, "Amina"): "–", listens(boss, "amina  EXAMPLE."): "–", listens(boss, "Boss Example"): "Boss Example",
		// Of those who are still there: a colleague whose listening she wrote down, and a namesake.
		listens(s.Browser, "Boss  example"): "Boss  example", listens(namesake, "Amina Example"): "Amina Example",
	}
	// Of another voice: whoever signs for one ends their own checks of it.
	other := s.reciter("b-voice", nil)
	voices := map[string]string{
		confirms(s.Browser, fr, "Head of the press"): "Head of the press", confirms(boss, other, "Amina Example"): "–",
		confirms(namesake, other, "Amina Example"): "Amina Example",
	}
	// What was recorded for us: the narrator signed, and is staff as well.
	ours := s.reciter("ours", fields{"commissioned": true, "name": "Amina Example"})
	withoutTriggers(t, a, `INSERT INTO voice_confirmations (reciter_id, commissioned, confirmed_by, confirmed_on, document_key, document_name, document_type, document_bytes, document_sha256, take_keys)
		VALUES ($1, TRUE, 'Amina Example', CURRENT_DATE, 'k', 'Statement.pdf', 'application/pdf', 1, repeat('0', 64), '{k}')`, ours)

	all := everythingPersonal(a)
	erase := func(id uuid.UUID) {
		t.Helper()
		if err := db.InTx(t.Context(), a.Pool, func(tx db.Tx) error { return all.Erase(t.Context(), tx, id) }); err != nil {
			t.Fatal(err)
		}
	}
	// A listener who only has the same name takes nothing away.
	a.SignUp("namesake@b.test", password)
	a.Exec(`UPDATE users SET name = 'Boss Example' WHERE email = 'namesake@b.test'`)
	erase(uuid.MustParse(a.Rows(`SELECT id::TEXT FROM users WHERE email = 'namesake@b.test'`)[0][0]))
	// Whoever leaves us is taken out of the groups first: the log still knows.
	a.Exec(`INSERT INTO audit_log (actor_kind, action, subject_type, subject_id) VALUES ('cli', 'group_membership.add', 'user', $1)`, id)
	rest := func(table, column string) string {
		return fmt.Sprint(a.Rows(fmt.Sprintf(`SELECT (to_jsonb(t) - '{created_by,withdrawn_by,%s}'::TEXT[])::TEXT FROM %s t ORDER BY id`, column, table)))
	}
	before := rest("listening_checks", "listened_by") + rest("voice_confirmations", "confirmed_by")
	entries := a.Count(`SELECT COUNT(*) FROM audit_log`)
	erase(person)

	if after := rest("listening_checks", "listened_by") + rest("voice_confirmations", "confirmed_by"); after != before {
		t.Errorf("more than the name has changed, from\n%s\nto\n%s", before, after)
	}
	if n := a.Count(`SELECT COUNT(*) FROM audit_log`); n != entries {
		t.Errorf("%d entries in the log, there were %d", n, entries)
	}
	a.StartWorker() // everythingPersonal has stopped it
	for _, l := range []struct {
		path, column, subject string
		want                  map[string]string
	}{
		{"/listening-checks", "listened_by", "listening_check", checks}, {"/voice-confirmations", "confirmed_by", "voice_confirmation", voices},
	} {
		rows := append(listOf(boss, "/v1/admin/reciters/"+fr+l.path), listOf(boss, "/v1/admin/reciters/"+other+l.path)...)
		if len(rows) != len(l.want) {
			t.Errorf("%s: %d rows", l.path, len(rows))
		}
		for _, r := range rows {
			if r[l.column] != l.want[r["id"].(string)] || r["withdrawn_at"] != nil || l.column == "listened_by" && r["holds"] != true {
				t.Errorf("%v, want the name %q", r, l.want[r["id"].(string)])
			}
			logged := a.Rows(fmt.Sprintf(`SELECT changes #>> '{%s,to}' FROM audit_log WHERE subject_type = '%s' AND subject_id = '%s'`, l.column, l.subject, r["id"]))
			if len(logged) != 1 || logged[0][0] != l.want[r["id"].(string)] {
				t.Errorf("the log says %v of %s %v", logged, l.subject, r["id"])
			}
		}
	}
	if boss.Send(200, "GET", "/v1/admin/reciters/"+other, nil)["is_confirmed"] != true || boss.Send(200, "GET", "/v1/admin/reciters/"+fr+"/surahs", nil)["items"].([]any)[111].(fields)["is_listened"] != true {
		t.Error("a proof without a name does not count any more")
	}
	if left := a.Rows(`SELECT confirmed_by FROM voice_confirmations WHERE commissioned`); fmt.Sprint(left) != "[[Amina Example]]" {
		t.Errorf("the narrator signed: %v", left)
	}

	// The way of the erasing lets only that through, and only in its transaction.
	try := func(erasing bool, sql string) error {
		tx, err := a.Pool.Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(context.WithoutCancel(t.Context())) }()
		if erasing {
			if _, err := tx.Exec(t.Context(), `SELECT set_config('qp.erased_person', $1, TRUE)`, id); err != nil {
				t.Fatal(err)
			}
		}
		tag, err := tx.Exec(t.Context(), sql)
		if err == nil && tag.RowsAffected() == 0 {
			t.Errorf("%s: finds nothing, so it proves nothing", sql)
		}
		return err
	}
	const toCheck, toVoice = `UPDATE listening_checks SET listened_by = '–'`, `UPDATE voice_confirmations SET confirmed_by = '–'`
	const ofCheck, ofVoice = ` WHERE listened_by = 'Boss Example'`, ` WHERE confirmed_by = 'Head of the press'`
	const toLog, ofLog = `UPDATE audit_log SET changes = jsonb_set(changes, '{listened_by,to}', '"–"')`, ` WHERE subject_type = 'listening_check' AND changes #>> '{listened_by,to}' = 'Boss Example'`
	for _, sql := range []string{toCheck + ofCheck, toVoice + ofVoice, toLog + ofLog} {
		if err := try(true, sql); err != nil {
			t.Errorf("%s: %v", sql, err)
		}
		if err := try(false, sql); err == nil {
			t.Errorf("without saying whom it erases: %s", sql)
		}
	}
	for _, sql := range []string{
		toCheck + `, files_sha256 = 'x'` + ofCheck, toCheck + `, surah_id = 1` + ofCheck, toCheck + `, created_at = NOW()` + ofCheck,
		toCheck + `, created_by = NULL, listened_to_all = TRUE, ended_at = NOW()` + ofCheck,
		`UPDATE listening_checks SET listened_by = 'Somebody'` + ofCheck, `UPDATE listening_checks SET listened_by = 'Somebody' WHERE listened_by = '–'`,
		`DELETE FROM listening_checks` + ofCheck,
		toVoice + `, document_key = 'x'` + ofVoice, toVoice + `, confirmed_on = '2020-01-01'` + ofVoice, toVoice + ` WHERE commissioned`,
		`UPDATE voice_confirmations SET confirmed_by = 'Somebody'` + ofVoice, `DELETE FROM voice_confirmations` + ofVoice,
		toLog + `, action = 'x'` + ofLog, `UPDATE audit_log SET changes = NULL` + ofLog,
		`UPDATE audit_log SET changes = jsonb_set(changes, '{listened_by,to}', '"Somebody"')` + ofLog,
		`UPDATE audit_log SET changes = changes || '{"listened_by": "–"}' WHERE subject_type = 'source' AND changes IS NOT NULL`,
	} {
		if err := try(true, sql); err == nil {
			t.Errorf("an erasing may do more than it should: %s", sql)
		}
	}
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
		var raw, small bytes.Buffer
		if err := db.Snapshot(t.Context(), a.Pool, func(q *sqlcdb.Queries) error {
			_, err := all.Export(t.Context(), q, id, &raw)
			return err
		}); err != nil {
			t.Fatal(err)
		}
		out := map[string]any{}
		if err := json.Unmarshal(raw.Bytes(), &out); err != nil {
			t.Fatalf("%v in %s", err, raw.Bytes())
		}
		if err := json.Compact(&small, raw.Bytes()); err != nil {
			t.Fatal(err)
		}
		return out, small.Bytes()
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
	if want := []string{"account", "bookmarks", "data_requests", "groups", "notifications", "sign_in"}; !slices.Equal(parts, want) {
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
