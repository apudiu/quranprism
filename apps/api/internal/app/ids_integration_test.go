//go:build integration

package app_test

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"

	program "github.com/apudiu/quranprism/api/internal/app"
	"github.com/apudiu/quranprism/api/internal/modules/acl"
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
	group := a.Rows(`SELECT id::TEXT FROM groups ORDER BY name`)[0][0]
	right := a.Rows(`SELECT id::TEXT FROM permissions ORDER BY name`)[0][0]
	user := a.Rows(`SELECT id::TEXT FROM users`)[0][0]
	behindTheTriggers(a, `TRUNCATE sajdah_notes, ayahs, surah_meanings, surahs, arabic_sources CASCADE`)
	if _, err := textOf(a).Ingest(t.Context()); err != nil {
		t.Fatal(err)
	}
	mark(b, 1, 1, nil)

	why := fields{"reason": "r"}
	bodies := map[string]any{
		"update-edition": fields{"title": "T"}, "update-group": fields{"name": "N"}, "add-group-permission": fields{"permission_id": right},
		"update-language": fields{"name_english": "N"}, "withdraw-permission-record": why, "update-source": fields{"name": "N"},
		"approve-source": fields{"criteria": met, "reason": "r"}, "create-permission-record": permission(b, s, nil), "purge-source": fields{"slug": "example-press"},
		"refuse-source": why, "withdraw-source": why, "update-translator": fields{"name": "N"}, "add-user-to-group": fields{"group_id": group},
		"update-bookmark": fields{"note_md": "N"}, "rename-bookmark-category": fields{"name": "N"},
	}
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
				filters++
				for _, none := range []string{uuid.Nil.String(), uuid.NewString()} {
					if found := listOf(b, path+"?"+p.Name+"="+none); len(found) != 0 {
						t.Errorf("%s: %s=%s finds %v", op.OperationID, p.Name, none, found)
					}
				}
				if len(listOf(b, path)) == 0 {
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
					paths++
					if op.OperationID == "upload-permission-document" {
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
	if paths < 72 || filters < 8 {
		t.Errorf("only %d paths and %d filters were tried", paths, filters)
	}

	// The same in a body.
	none := uuid.Nil.String()
	b.Refused(422, "validation_failed", "POST", "/v1/admin/sources/"+s+"/permission-records", permission(b, s, fields{"follows_id": none}))
	b.Refused(422, "validation_failed", "POST", "/v1/admin/country-blocks", fields{"source_id": none, "edition_id": e, "country": "DE", "reason": "r"})
	b.Refused(422, "validation_failed", "POST", "/v1/admin/country-blocks", fields{"source_id": none, "country": "DE", "reason": "r"})
}

func TestTextAndNumbersThatCannotBeAsked(t *testing.T) {
	a, b := staff(t)
	a.Grant(admin, "Everything", "audit_log:view", "user:view", "group:view")
	for _, path := range []string{"audit-log?action=%ff", "sources?search=%ff", "translators?language=%ff", "users?email=%ff", "sources/%ff"} {
		if status, p := b.Do("GET", "/v1/admin/"+path, nil); status != 422 || p["code"] != "invalid_text" {
			t.Errorf("%s: %d %v", path, status, p)
		}
	}
	for _, list := range []string{"audit-log", "sources", "editions", "translators", "languages", "permission-records", "country-blocks", "users", "groups"} {
		b.Send(200, "GET", "/v1/admin/"+list+"?offset=2147483647", nil)
		for _, offset := range []string{"2147483648", "4294967296", "99999999999999999999", "-1"} {
			b.Refused(422, "validation_failed", "GET", "/v1/admin/"+list+"?offset="+offset, nil)
		}
	}
	if status, p := b.Do("POST", "/v1/admin/languages", json.RawMessage(`{"tag":"de","name_native":"`+"\xff"+`","name_english":"German","direction":"ltr"}`)); status != 422 || p["code"] != "invalid_text" {
		t.Errorf("no UTF-8 in a body: %d %v", status, p)
	}
}
