//go:build integration

package app_test

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"

	program "github.com/apudiu/quranprism/api/internal/app"
	"github.com/apudiu/quranprism/api/internal/modules/acl"
	"github.com/apudiu/quranprism/api/internal/modules/catalog/texts/textstest"
)

type operation struct {
	OperationID string `json:"operationId"`
	Parameters  []struct {
		Name, In string
		Schema   struct{ Format string }
	}
	RequestBody *struct{} `json:"requestBody"`
}

// An id that nothing has finds nothing, in no operation there is: 404 in the path, an empty
// list as a filter. uuid.Nil is one of them, and must never count as "none was sent".
func TestAnIDThatNothingHas(t *testing.T) {
	a, b := staff(t)
	var everything []string
	for _, p := range acl.PermissionCatalog {
		everything = append(everything, p.Name)
	}
	a.Grant(admin, "Everything", everything...)
	// Something of each kind, which could be found by mistake.
	s := approvedSource(b, "example-press")
	e := newEdition(b, s, "the-meanings")
	permit(b, s, nil)
	b.Send(201, "POST", "/v1/admin/country-blocks", fields{"source_id": s, "country": "FR", "reason": "r"})
	ingested(t, a)
	version := imported(b, e, textstest.CSV("invented", "1.0.0", "2026-01-10", textstest.Whole(1)))
	waitFor(b, version, "checking")
	r := studio{b, t, a, s, e}.reciter("a-voice", nil)
	b.Send(201, "POST", "/v1/admin/country-blocks", fields{"reciter_id": r, "country": "FR", "reason": "r"})
	arabic := studio{b, t, a, s, e}.arabic("a-reciter", nil)
	studio{b, t, a, s, e}.takes(arabic, 108, 1, 1, nil, tone(t, 1))
	group := a.Rows(`SELECT id::TEXT FROM groups ORDER BY name`)[0][0]
	right := a.Rows(`SELECT id::TEXT FROM permissions ORDER BY name`)[0][0]
	user := a.Rows(`SELECT id::TEXT FROM users`)[0][0]
	mark(b, 1, 1, nil)

	why := fields{"reason": "r"}
	bodies := map[string]any{
		"update-edition": fields{"title": "T"}, "update-group": fields{"name": "N"}, "add-group-permission": fields{"permission_id": right},
		"update-language": fields{"name_english": "N"}, "withdraw-permission-record": why, "update-source": fields{"name": "N"},
		"approve-source": fields{"criteria": met, "reason": "r"}, "create-permission-record": permission(b, s, nil), "purge-source": fields{"slug": "example-press"},
		"refuse-source": why, "withdraw-source": why, "update-translator": fields{"name": "N"}, "add-user-to-group": fields{"group_id": group},
		"update-bookmark": fields{"note_md": "N"}, "rename-bookmark-category": fields{"name": "N"},
		"answer-text-finding": fields{"answer": "accept", "reason": "r"}, "refuse-text-version": why, "withdraw-text-version": why,
		"answer-alike-text-findings": fields{"kind": "markup", "pattern": "p", "count": 1, "reason": "r"},
		"compare-surah-of-text":      fields{"verdict": "same", "compared_with": "p"},
		"update-reciter":             fields{"name": "N"}, "withdraw-voice-confirmation": why, "withdraw-listening-check": why,
		"create-voice-confirmation": fields{"confirmed_by": "N", "confirmed_on": "2026-01-01", "document": "x", "document_name": "x"},
		"create-listening-check":    fields{"surah": 1, "files_sha256": strings.Repeat("0", 64), "listened_by": "N", "is_not_the_narrator": true, "listened_to_all": true},
		"clear-audio-finding":       fields{"finding": "length", "reason": "r"},
		"complete-audio-check":      fields{"surah": 1, "files_sha256": strings.Repeat("0", 64)},
		"publish-reciter-surah":     fields{"surah": 1}, "withdraw-reciter-surah": fields{"surah": 1, "reason": "r"}, "withdraw-reciter": why,
	}
	// What has to be there before anything is looked for.
	queries := map[string]string{
		"import-text": "?retrieved_on=2026-05-01", "list-text-segments": "?surah=1",
		"compare-text-versions": "?before=" + version, "list-text-changes": "?before=" + version,
		"upload-audio": "?surah=1&ayah_from=1&ayah_to=1", "upload-audio-zip": "?surah=1",
		"list-reciter-surahs": "?", "get-reciter-surah": "?", "list-reciter-offers": "?", "get-reciter-offer": "?", "list-audio-findings": "?", // which text is asked for below
	}
	// Lists that are too long to be asked for as a whole.
	needs := map[string]string{"list-audio-files": arabic, "list-audio-uploads": arabic}
	// The other id of a path that has two.
	real := map[string]string{"user_id": user, "id": group}

	raw, err := program.OpenAPI()
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Paths map[string]map[string]operation
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	paths, filters := 0, 0
	for path, operations := range doc.Paths {
		for method, op := range operations {
			method = strings.ToUpper(method)
			var ids []string
			for _, p := range op.Parameters {
				if p.Schema.Format != "uuid" {
					continue
				}
				if p.In == "path" {
					ids = append(ids, p.Name)
					continue
				}
				if queries[op.OperationID] != "" { // below
					continue
				}
				filters++
				all := path + "?"
				if one := needs[op.OperationID]; one != "" {
					all += "reciter_id=" + one + "&"
				}
				asked := all
				if p.Name == "reciter_id" {
					asked = path + "?"
				}
				for _, none := range []string{uuid.Nil.String(), uuid.NewString()} {
					if found := listOf(b, asked+p.Name+"="+none); len(found) != 0 {
						t.Errorf("%s: %s=%s finds %v", op.OperationID, p.Name, none, found)
					}
				}
				if len(listOf(b, all)) == 0 {
					t.Errorf("%s finds nothing without a filter, so this proves nothing", op.OperationID)
				}
			}
			if len(ids) == 0 {
				continue
			}
			for _, none := range []string{uuid.Nil.String(), uuid.NewString()} {
				for _, wrong := range ids {
					at := path
					for _, name := range ids {
						if name == wrong {
							at = strings.Replace(at, "{"+name+"}", none, 1)
						} else {
							at = strings.Replace(at, "{"+name+"}", real[name], 1)
						}
					}
					at = strings.Replace(at, "{surah}", "1", 1)
					paths++
					at += queries[op.OperationID]
					if strings.HasPrefix(op.OperationID, "upload-") || op.OperationID == "import-text" {
						b.Upload(404, at, letter)
						continue
					}
					body := bodies[op.OperationID]
					if op.RequestBody != nil && body == nil {
						t.Fatalf("%s is new: say above what a body looks like that it takes", op.OperationID)
					}
					if status, p := b.Do(method, at, body); status != 404 {
						t.Errorf("%s %s: %d %v, want 404", method, at, status, p)
					}
				}
			}
		}
	}
	if paths < 76 || filters < 8 {
		t.Errorf("only %d paths and %d filters were tried", paths, filters)
	}

	for _, none := range []string{uuid.Nil.String(), uuid.NewString()} {
		b.Refused(404, "text_version_not_found", "GET", "/v1/admin/text-versions/"+version+"/comparison?before="+none, nil)
		b.Refused(404, "text_version_not_found", "GET", "/v1/admin/text-versions/"+version+"/changes?before="+none, nil)
	}

	for _, none := range []string{uuid.Nil.String(), uuid.NewString()} {
		b.Refused(422, "text_missing", "GET", "/v1/admin/reciters/"+r+"/surahs?text_version_id="+none, nil)
		b.Refused(422, "text_missing", "GET", "/v1/admin/reciters/"+r+"/surahs/1?text_version_id="+none, nil)
		for _, path := range []string{"offers", "offers/1", "audio-findings"} {
			if status, p := b.Do("GET", "/v1/admin/reciters/"+r+"/"+path+"?text_version_id="+none, nil); status < 400 || status >= 500 {
				t.Errorf("%s of a text that nobody has: %d %v", path, status, p)
			}
		}
	}

	// The same in a body.
	none := uuid.Nil.String()
	b.Refused(422, "validation_failed", "POST", "/v1/admin/sources/"+s+"/permission-records", permission(b, s, fields{"follows_id": none}))
	b.Refused(422, "validation_failed", "POST", "/v1/admin/country-blocks", fields{"source_id": none, "edition_id": e, "country": "DE", "reason": "r"})
	b.Refused(422, "validation_failed", "POST", "/v1/admin/country-blocks", fields{"source_id": none, "country": "DE", "reason": "r"})
}

func TestTextAndNumbersThatCannotBeAsked(t *testing.T) {
	a, b := staff(t)
	a.Grant(admin, "Everything", "audit_log:view", "user:view", "group:view", "reciter:view", "audio_file:view")
	for _, path := range []string{"audit-log?action=%ff", "sources?search=%ff", "translators?language=%ff", "users?email=%ff", "sources/%ff"} {
		if status, p := b.Do("GET", "/v1/admin/"+path, nil); status != 422 || p["code"] != "invalid_text" {
			t.Errorf("%s: %d %v", path, status, p)
		}
	}
	for _, list := range []string{"audit-log", "sources", "editions", "translators", "languages", "permission-records", "text-versions", "country-blocks", "reciters", "audio-files", "audio-uploads", "users", "groups"} {
		list += "?"
		if strings.HasPrefix(list, "audio-") {
			list += "reciter_id=" + uuid.NewString() + "&"
		}
		b.Send(200, "GET", "/v1/admin/"+list+"offset=2147483647", nil)
		for _, offset := range []string{"2147483648", "4294967296", "99999999999999999999", "-1"} {
			b.Refused(422, "validation_failed", "GET", "/v1/admin/"+list+"offset="+offset, nil)
		}
	}
	if status, p := b.Do("POST", "/v1/admin/languages", json.RawMessage(`{"tag":"de","name_native":"`+"\xff"+`","name_english":"German","direction":"ltr"}`)); status != 422 || p["code"] != "invalid_text" {
		t.Errorf("no UTF-8 in a body: %d %v", status, p)
	}
}
