//go:build integration

package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"mime"
	"net/http"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/fx"

	program "github.com/apudiu/quranprism/api/internal/app"
	"github.com/apudiu/quranprism/api/internal/apptest"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/platform/storage/storagetest"
)

var catalogPermissions = []string{
	"language:view", "language:create", "language:update", "language:disable",
	"source:view", "source:create", "source:update", "source:purge",
	"translator:view", "translator:create", "translator:update", "translator:disable", "edition:publish", "edition:import_text",
}

// staff is somebody with every permission of the catalog, on an API with a file store.
func staff(t *testing.T, options ...fx.Option) (*apptest.App, *apptest.Browser) {
	t.Helper()
	storagetest.Env(t)
	a := apptest.Start(t, options...)
	b := a.SignUp(admin, password)
	a.Grant(admin, "Catalog", catalogPermissions...)
	return a, b
}

var met = fields{"recognised_publisher": true, "named_translator": true, "identifiable_edition": true, "traceable_origin": true, "no_copy": true}

func with(base fields, change fields) fields {
	out := fields{}
	for k, v := range base {
		out[k] = v
	}
	for k, v := range change {
		if v == nil {
			delete(out, k)
		} else {
			out[k] = v
		}
	}
	return out
}

func newSource(b *apptest.Browser, slug string) string {
	return b.Send(201, "POST", "/v1/admin/sources", fields{
		"slug": slug, "name": "Example Press", "kind": "publisher", "url": "https://example.org", "description": "We translate word by word.",
	})["id"].(string)
}

func approvedSource(b *apptest.Browser, slug string) string {
	s := newSource(b, slug)
	b.Send(200, "POST", "/v1/admin/sources/"+s+"/approve", fields{"criteria": met, "reason": "It has issued the work since 1990."})
	return s
}

func newEdition(b *apptest.Browser, source, slug string) string {
	language := idOfLanguage(b, "fr")
	translator := b.Send(201, "POST", "/v1/admin/translators", fields{"language_id": language, "name": "A team for " + slug})["id"].(string)
	return b.Send(201, "POST", "/v1/admin/editions", fields{
		"slug": slug, "translator_id": translator, "source_id": source, "title": "The meanings",
	})["id"].(string)
}

func idOfLanguage(b *apptest.Browser, tag string) string {
	for _, l := range listOf(b, "/v1/admin/languages?limit=100") {
		if l["tag"] == tag {
			return l["id"].(string)
		}
	}
	return ""
}

func listOf(b *apptest.Browser, path string) []fields {
	var out []fields
	for _, i := range b.Send(200, "GET", path, nil)["items"].([]any) {
		out = append(out, i.(fields))
	}
	return out
}

var letter = []byte("%PDF-1.7\nyou may\n%%EOF\n")

func inDays(n int) string { return time.Now().UTC().AddDate(0, 0, n).Format(time.DateOnly) }

// permission is a body that is accepted, for the whole Source and the whole world.
func permission(b *apptest.Browser, source string, change fields) fields {
	doc := b.Upload(201, "/v1/admin/sources/"+source+"/permission-documents", letter)["document"]
	return with(fields{
		"uses": []string{"text_display"}, "whole_source": true, "worldwide": true, "valid_from": inDays(-10), "valid_until": inDays(300),
		"credit": "© Example Press", "only_while_text_is_latest": false, "document": doc, "document_name": "letter.pdf",
	}, change)
}

func permit(b *apptest.Browser, source string, change fields) fields {
	return b.Send(201, "POST", "/v1/admin/sources/"+source+"/permission-records", permission(b, source, change))
}

// problems are the places that an error names, in order.
func problems(p fields) []string {
	var out []string
	list, _ := p["errors"].([]any)
	for _, e := range list {
		out = append(out, e.(fields)["location"].(string))
	}
	slices.Sort(out)
	return out
}

func TestLanguages(t *testing.T) {
	_, b := staff(t)
	var tags []string
	for _, l := range listOf(b, "/v1/admin/languages") {
		tags = append(tags, fmt.Sprint(l["tag"], " ", l["name_native"], " ", l["direction"]))
	}
	want := []string{"ar العربية rtl", "bn বাংলা ltr", "zh-Hans 简体中文 ltr", "en English ltr", "fr Français ltr", "fa فارسی rtl"}
	if !slices.Equal(tags, want) {
		t.Errorf("a new database has %q, want %q", tags, want)
	}

	german := fields{"tag": "de", "name_native": "Deutsch", "name_english": "German", "direction": "ltr"}
	de := b.Send(201, "POST", "/v1/admin/languages", german)["id"].(string)
	b.Refused(409, "language_exists", "POST", "/v1/admin/languages", german)
	for _, tag := range []string{"", "xx", "DE", "zh-hans", "iw", "ar-EG", "arb", "ara", "und", "en-UK", "german", "de_DE", "en-u-nu-latn", "mul"} {
		b.Refused(422, "validation_failed", "POST", "/v1/admin/languages", with(german, fields{"tag": tag}))
	}
	for _, tag := range []string{"es-419", "sr-Latn", "nb", "prs"} {
		b.Send(201, "POST", "/v1/admin/languages", with(german, fields{"tag": tag}))
	}
	b.Refused(422, "validation_failed", "POST", "/v1/admin/languages", with(german, fields{"tag": "nl", "name_native": "  "}))
	b.Refused(422, "validation_failed", "PATCH", "/v1/admin/languages/"+de, fields{"tag": "nl"})

	if l := b.Send(200, "PATCH", "/v1/admin/languages/"+de, fields{"name_native": " Deutsch (neu) "}); l["name_native"] != "Deutsch (neu)" || l["name_english"] != "German" {
		t.Errorf("%v", l)
	}
	if l := b.Send(200, "POST", "/v1/admin/languages/"+de+"/disable", nil); l["is_disabled"] != true {
		t.Errorf("%v", l)
	}
	if l := listOf(b, "/v1/admin/languages?disabled=true"); len(l) != 1 || l[0]["tag"] != "de" {
		t.Errorf("disabled: %v", l)
	}
	b.Send(200, "POST", "/v1/admin/languages/"+de+"/enable", nil)
	if l := listOf(b, "/v1/admin/languages?search=NEU"); len(l) != 1 || l[0]["is_disabled"] != false {
		t.Errorf("found: %v", l)
	}
	ar := idOfLanguage(b, "ar")
	b.Refused(409, "arabic_is_fixed", "POST", "/v1/admin/languages/"+ar+"/disable", nil)
	b.Refused(409, "arabic_is_fixed", "PATCH", "/v1/admin/languages/"+ar, fields{"direction": "ltr"})
	b.Refused(404, "language_not_found", "PATCH", "/v1/admin/languages/"+uuid.NewString(), fields{"direction": "ltr"})
}

// SRC-2, SRC-3: nothing is approved without all answers and a reason.
func TestDecidingAboutASource(t *testing.T) {
	a, b := staff(t)
	if n := a.Count(`SELECT COUNT(*) FROM sources`); n != 0 {
		t.Errorf("%d Sources are there from the start", n)
	}
	s := newSource(b, "example-press")
	at := "/v1/admin/sources/" + s
	good := fields{"criteria": met, "reason": "It has issued the work since 1990."}
	for name, body := range map[string]fields{
		"no reason":     with(good, fields{"reason": nil}),
		"blank reason":  with(good, fields{"reason": " \n "}),
		"unseen reason": with(good, fields{"reason": "\u200b\u2063\ufeff"}),
		"no answers":    with(good, fields{"criteria": nil}),
		"four answers":  with(good, fields{"criteria": with(met, fields{"no_copy": nil})}),
	} {
		if status, p := b.Do("POST", at+"/approve", body); status != 422 {
			t.Errorf("%s: %d %v", name, status, p)
		}
	}
	for question := range met {
		p := b.Send(422, "POST", at+"/approve", with(good, fields{"criteria": with(met, fields{question: false})}))
		if p["code"] != "criteria_not_met" || !slices.Equal(problems(p), []string{"body.criteria." + question}) {
			t.Errorf("%s: %v", question, p)
		}
	}
	b.Send(200, "PATCH", at, fields{"description": ""})
	if p := b.Send(422, "POST", at+"/approve", good); !slices.Equal(problems(p), []string{"description"}) {
		t.Errorf("without its own words: %v", p)
	}
	b.Send(200, "PATCH", at, fields{"description": "Its own words."})
	if one := b.Send(200, "GET", at, nil); one["state"] != "proposed" || one["decided_at"] != nil {
		t.Fatalf("refused approvals changed it: %v", one)
	}

	one := b.Send(200, "POST", at+"/approve", good)
	if one["state"] != "approved" || one["reason"] != good["reason"] || one["decided_by_name"] != "Amina" || one["decided_at"] == nil || len(one["criteria_met"].([]any)) != 5 {
		t.Errorf("approved: %v", one)
	}
	b.Refused(422, "criteria_not_met", "PATCH", at, fields{"description": " "})
	b.Refused(409, "wrong_state", "POST", at+"/approve", good)
	b.Refused(409, "wrong_state", "POST", at+"/refuse", fields{"reason": "r"})
	b.Send(422, "POST", at+"/withdraw", fields{})
	b.Refused(422, "validation_failed", "POST", at+"/withdraw", fields{"reason": "  "})
	if one := b.Send(200, "POST", at+"/withdraw", fields{"reason": "Its terms ended."}); one["state"] != "withdrawn" || one["reason"] != "Its terms ended." {
		t.Errorf("withdrawn: %v", one)
	}
	b.Refused(409, "wrong_state", "POST", at+"/withdraw", fields{"reason": "r"})
	b.Send(200, "POST", at+"/approve", good)

	other := "/v1/admin/sources/" + newSource(b, "a-mirror")
	if one := b.Send(200, "POST", other+"/refuse", fields{"reason": "A mirror."}); one["state"] != "refused" || len(one["criteria_met"].([]any)) != 0 {
		t.Errorf("refused: %v", one)
	}
	if l := listOf(b, "/v1/admin/sources?state=refused"); len(l) != 1 || l[0]["slug"] != "a-mirror" {
		t.Errorf("list: %v", l)
	}
	if page := b.Send(200, "GET", "/v1/admin/sources?limit=1&search=EXAMPLE", nil); page["total"] != 2.0 || len(page["items"].([]any)) != 1 {
		t.Errorf("page: %v", page)
	}

	valid := fields{"slug": "third", "name": "N", "kind": "publisher", "url": "https://example.org"}
	b.Refused(409, "slug_taken", "POST", "/v1/admin/sources", with(valid, fields{"slug": "example-press"}))
	for _, bad := range []fields{{"slug": "Third"}, {"slug": "-third"}, {"slug": "a--b"}, {"url": "javascript:alert(1)"}, {"url": "example.org"}, {"url": "https://a b"}, {"url": "https://?"}, {"url": "https://"},
		{"url": `https://"><script>`}, {"url": "https://good.example@bad.example"}, {"url": "//example.org"}, {"url": "ftp://example.org"}, {"url": "https://a_b\u202e.org"},
		{"name": "\u200b"}, {"name": " "}, {"kind": "friend"}} {
		b.Refused(422, "validation_failed", "POST", "/v1/admin/sources", with(valid, bad))
	}

	if one := b.Send(201, "POST", "/v1/admin/sources", with(valid, fields{"slug": "address", "url": ` HTTPS://example.org/a b/"x"?q=1 `})); one["url"] != "https://example.org/a%20b/%22x%22?q=1" {
		t.Errorf("an address as it was understood: %v", one["url"])
	}
	// What is said about it may be seen by nobody while it is a proposal, but not in an approval.
	unseen := "/v1/admin/sources/" + b.Send(201, "POST", "/v1/admin/sources", with(valid, fields{"slug": "unseen", "description": "\u200b"}))["id"].(string)
	b.Refused(422, "criteria_not_met", "POST", unseen+"/approve", good)

	// Whatever a program does, the database holds the rule.
	for name, sql := range map[string]string{
		"approval without a reason":  `UPDATE sources SET state = 'approved', reason = ' ' WHERE slug = 'example-press'`,
		"approval without an answer": `UPDATE sources SET state = 'approved', criteria = '{no_copy}' WHERE slug = 'example-press'`,
		"approval from nothing":      `INSERT INTO sources (slug, name, kind, url, state) VALUES ('x', 'x', 'publisher', 'https://x', 'approved')`,
		"another slug":               `UPDATE sources SET slug = 'x' WHERE slug = 'example-press'`,
	} {
		if _, err := a.Pool.Exec(t.Context(), sql); err == nil {
			t.Errorf("%s is possible", name)
		}
	}
}

func TestTranslatorsAndEditions(t *testing.T) {
	a, b := staff(t)
	s := approvedSource(b, "example-press")
	fr, ar := idOfLanguage(b, "fr"), idOfLanguage(b, "ar")

	// TRA-2, also for a program that does not ask.
	b.Refused(422, "arabic_has_no_translator", "POST", "/v1/admin/translators", fields{"language_id": ar, "name": "N"})
	if _, err := a.Pool.Exec(t.Context(), `INSERT INTO translators (language_id, name) VALUES ($1, 'N')`, ar); err == nil {
		t.Error("the database takes a Translator of Arabic")
	}
	b.Refused(422, "validation_failed", "POST", "/v1/admin/translators", fields{"language_id": uuid.NewString(), "name": "N"})
	b.Refused(422, "validation_failed", "POST", "/v1/admin/translators", fields{"language_id": fr, "name": " "})
	tr := b.Send(201, "POST", "/v1/admin/translators", fields{"language_id": fr, "name": "A Team", "bio": "Four people."})
	if tr["language"] != "fr" || tr["bio"] != "Four people." {
		t.Errorf("%v", tr)
	}
	b.Refused(409, "translator_exists", "POST", "/v1/admin/translators", fields{"language_id": fr, "name": "A Team"})
	at := "/v1/admin/translators/" + tr["id"].(string)
	b.Refused(422, "validation_failed", "PATCH", at, fields{"language_id": ar})
	for _, tag := range []string{"ar", "en"} {
		if _, err := a.Pool.Exec(t.Context(), `UPDATE translators SET language_id = (SELECT id FROM languages WHERE tag = $1)`, tag); err == nil {
			t.Errorf("a Translator can move to %s", tag)
		}
	}
	if one := b.Send(200, "PATCH", at, fields{"bio": ""}); one["bio"] != "" || one["name"] != "A Team" {
		t.Errorf("%v", one)
	}

	good := fields{
		"slug": "the-meanings", "translator_id": tr["id"], "source_id": s, "title": "The meanings", "year": 2021,
		"edition": "2nd edition", "isbn": "978-0-306-40615-7", "reviser": "Somebody",
	}
	e := b.Send(201, "POST", "/v1/admin/editions", good)
	if e["state"] != "draft" || e["isbn"] != "9780306406157" || e["year"] != 2021.0 || e["numbering"] != "standard" || e["source_slug"] != "example-press" || e["language"] != "fr" {
		t.Errorf("%v", e)
	}
	b.Refused(409, "slug_taken", "POST", "/v1/admin/editions", good)
	for _, bad := range []fields{
		{"isbn": "978-0-306-40615-8"}, {"isbn": "12345"}, {"isbn": "030640615X"}, {"year": 12}, {"title": " "}, {"numbering": "own"},
		{"source_id": uuid.NewString()}, {"translator_id": uuid.NewString()}, {"slug": "The"},
	} {
		b.Refused(422, "validation_failed", "POST", "/v1/admin/editions", with(good, with(fields{"slug": "other"}, bad)))
	}
	b.Send(201, "POST", "/v1/admin/editions", with(good, fields{"slug": "ten-digits", "isbn": "0-8044-2957-X", "numbering": "other"}))
	at = "/v1/admin/editions/" + e["id"].(string)
	if one := b.Send(200, "PATCH", at, fields{"year": 0, "isbn": ""}); one["year"] != nil || one["isbn"] != "" || one["title"] != "The meanings" {
		t.Errorf("%v", one)
	}
	b.Refused(422, "validation_failed", "PATCH", at, fields{"source_id": s})
	other := newSource(b, "other")
	if _, err := a.Pool.Exec(t.Context(), `UPDATE editions SET source_id = $1`, other); err == nil {
		t.Error("an Edition can move to another Source")
	}
	for filter, n := range map[string]int{
		"": 2, "?language=fr": 2, "?language=en": 0, "?state=published": 0, "?source_id=" + s: 2, "?source_id=" + other: 0, "?search=ten": 1,
		"?translator_id=" + tr["id"].(string): 2,
	} {
		if l := listOf(b, "/v1/admin/editions"+filter); len(l) != n {
			t.Errorf("%q: %d Editions, want %d", filter, len(l), n)
		}
	}
	b.Refused(404, "edition_not_found", "GET", "/v1/admin/editions/"+uuid.NewString(), nil)
	b.Refused(404, "translator_not_found", "GET", "/v1/admin/translators/"+uuid.NewString(), nil)
}

// SRC-4, SRC-19: a publication names everything that is missing, and demo is no way around it.
func TestPublishingAnEdition(t *testing.T) {
	a, b := staff(t)
	s := newSource(b, "example-press")
	e := newEdition(b, s, "the-meanings")
	at := "/v1/admin/editions/" + e
	refusedFor := func(want ...string) {
		t.Helper()
		p := b.Send(422, "POST", at+"/publish", nil)
		if p["code"] != "permission_missing" || !slices.Equal(problems(p), want) {
			t.Errorf("missing: %v %v, want %v", p["code"], problems(p), want)
		}
	}
	translator := "/v1/admin/translators/" + b.Send(200, "GET", at, nil)["translator_id"].(string)
	b.Send(200, "POST", translator+"/disable", nil)
	refusedFor("edition.text", "permission.text_display", "source.approval", "translator.enabled")
	b.Send(200, "POST", translator+"/enable", nil)

	b.Send(200, "POST", at+"/demo", nil)
	b.Refused(409, "wrong_state", "POST", at+"/demo", nil)
	refusedFor("edition.text", "permission.text_display", "source.approval")
	b.Send(200, "POST", "/v1/admin/sources/"+s+"/approve", fields{"criteria": met, "reason": "r"})
	refusedFor("edition.text", "permission.text_display")

	// Permissions that do not reach here.
	other := newEdition(b, s, "another")
	permit(b, s, fields{"uses": []string{"recording", "storage"}})
	permit(b, s, fields{"whole_source": false, "edition_ids": []string{other}})
	permit(b, s, fields{"valid_from": inDays(1)})
	permit(b, s, fields{"valid_until": inDays(-1)})
	ended := permit(b, s, nil)["id"].(string)
	b.Send(200, "POST", "/v1/admin/permission-records/"+ended+"/withdraw", fields{"reason": "They wrote."})
	refusedFor("edition.text", "permission.text_display")

	permit(b, s, fields{"whole_source": false, "edition_ids": []string{e}, "worldwide": false, "countries": []string{"FR"}, "valid_until": inDays(0)})
	refusedFor("edition.text")
	hasText(t, a, e)
	if one := b.Send(200, "POST", at+"/publish", nil); one["state"] != "published" {
		t.Errorf("%v", one)
	}
	b.Refused(409, "wrong_state", "POST", at+"/publish", nil)
	b.Refused(409, "wrong_state", "POST", at+"/demo", nil) // what listeners have is disabled first
	b.Refused(409, "wrong_state", "POST", at+"/enable", nil)
	b.Send(200, "POST", at+"/disable", nil)
	b.Refused(409, "wrong_state", "POST", at+"/publish", nil)
	if one := b.Send(200, "POST", at+"/enable", nil); one["state"] != "draft" {
		t.Errorf("enabled again it is %v, and nobody has published it", one["state"])
	}
}

func TestPermissionRecords(t *testing.T) {
	a, b := staff(t)
	s, other := approvedSource(b, "example-press"), approvedSource(b, "other")
	e, foreign := newEdition(b, s, "the-meanings"), newEdition(b, other, "of-the-other")
	at := "/v1/admin/sources/" + s + "/permission-records"

	r := permit(b, s, fields{"uses": []string{"text_display", "recording"}, "whole_source": false, "edition_ids": []string{e, strings.ToUpper(e)},
		"worldwide": false, "countries": []string{"GB", "FR"}, "update_duties": "Within a week."})
	if r["status"] != "in_force" || r["days_left"] != 300.0 || fmt.Sprint(r["edition_ids"]) != "["+e+"]" || fmt.Sprint(r["countries"]) != "[FR GB]" ||
		r["document_type"] != "application/pdf" || r["document_bytes"] != float64(len(letter)) || r["created_by_name"] != "Amina" || r["update_duties"] != "Within a week." {
		t.Errorf("%v", r)
	}

	good := permission(b, s, nil)
	ofOther := permission(b, other, fields{"document": b.Upload(201, "/v1/admin/sources/"+other+"/permission-documents", []byte("%PDF-1.7\nother\n%%EOF"))["document"]})
	for name, c := range map[string]struct {
		code   string
		change fields
	}{
		"no uses":                       {"validation_failed", fields{"uses": []string{}}},
		"an unknown use":                {"validation_failed", fields{"uses": []string{"printing"}}},
		"it does not say for what":      {"validation_failed", fields{"whole_source": nil}},
		"for nothing":                   {"validation_failed", fields{"whole_source": false}},
		"for all and for one":           {"validation_failed", fields{"edition_ids": []string{e}}},
		"an Edition of another Source":  {"validation_failed", fields{"whole_source": false, "edition_ids": []string{e, foreign}}},
		"it does not say where":         {"validation_failed", fields{"worldwide": nil}},
		"nowhere":                       {"validation_failed", fields{"worldwide": false}},
		"everywhere and in one country": {"validation_failed", fields{"countries": []string{"FR"}}},
		"in no country":                 {"validation_failed", fields{"worldwide": false, "countries": []string{"UK"}}},
		"in small letters":              {"validation_failed", fields{"worldwide": false, "countries": []string{"fr"}}},
		"without a first day":           {"validation_failed", fields{"valid_from": nil}},
		"it does not say until when":    {"validation_failed", fields{"valid_until": nil}},
		"no day":                        {"validation_failed", fields{"valid_from": "2026-02-30"}},
		"days the wrong way round":      {"validation_failed", fields{"valid_until": inDays(-11)}},
		"without a credit":              {"validation_failed", fields{"credit": " "}},
		"it does not say about updates": {"validation_failed", fields{"only_while_text_is_latest": nil}},
		"without a document":            {"validation_failed", fields{"document": nil}},
		"a document that is not there":  {"document_missing", fields{"document": strings.Repeat("0", 64) + ".pdf"}},
		"a document of another Source":  {"document_missing", fields{"document": ofOther["document"]}},
		"a way out of the folder":       {"document_missing", fields{"document": "../" + ofOther["document"].(string)}},
		"it follows nothing":            {"validation_failed", fields{"follows_id": uuid.NewString()}},
	} {
		if status, p := b.Do("POST", at, with(good, c.change)); status != 422 || p["code"] != c.code {
			t.Errorf("%s: %d %v", name, status, p)
		}
	}
	if status, p := b.Do("POST", at, with(good, fields{"whole_source": false, "edition_ids": []string{"x"}})); status != 422 {
		t.Errorf("an id that is none: %d %v", status, p)
	}
	b.Refused(404, "source_not_found", "POST", "/v1/admin/sources/"+uuid.NewString()+"/permission-records", good)
	if n := a.Count(`SELECT COUNT(*) FROM permission_records`); n != 1 {
		t.Errorf("%d records after all that was refused", n)
	}
	forEver := with(good, nil)
	forEver["valid_until"] = json.RawMessage("null")
	if r := b.Send(201, "POST", at, forEver); r["valid_until"] != nil || r["days_left"] != nil || r["status"] != "in_force" {
		t.Errorf("without an end: %v", r)
	}

	// A change is a record that follows, of the same Source, and only one of them.
	old := r["id"].(string)
	b.Refused(422, "validation_failed", "POST", "/v1/admin/sources/"+other+"/permission-records", with(ofOther, fields{"follows_id": old}))
	next := permit(b, s, fields{"follows_id": old, "valid_from": inDays(5)})
	if was := b.Send(200, "GET", "/v1/admin/permission-records/"+old, nil); was["status"] != "in_force" || was["followed_by_id"] != next["id"] || was["days_left"] != 4.0 ||
		fmt.Sprint(was["ending"]) != "[map[countries:[FR GB] edition_id:"+e+" reciter_id:<nil> use:recording]]" { // the next one shows the text, and allows no recording
		t.Errorf("before the next one begins: %v", was)
	}
	if next["status"] != "not_yet" || next["follows_id"] != old {
		t.Errorf("the next one: %v", next)
	}
	b.Refused(409, "permission_followed_already", "POST", at, permission(b, s, fields{"follows_id": old}))
	last := permit(b, s, fields{"follows_id": next["id"], "valid_from": inDays(0)})
	if was := b.Send(200, "GET", "/v1/admin/permission-records/"+next["id"].(string), nil); was["status"] != "replaced" {
		t.Errorf("replaced before it began: %v", was)
	}

	withdraw := "/v1/admin/permission-records/" + last["id"].(string) + "/withdraw"
	b.Refused(422, "validation_failed", "POST", withdraw, fields{"reason": " "})
	if r := b.Send(200, "POST", withdraw, fields{"reason": "They wrote."}); r["status"] != "withdrawn" || r["withdrawn_reason"] != "They wrote." || r["withdrawn_by_name"] != "Amina" {
		t.Errorf("withdrawn: %v", r)
	}
	b.Refused(409, "permission_withdrawn", "POST", withdraw, fields{"reason": "again"})
	b.Refused(404, "permission_record_not_found", "POST", "/v1/admin/permission-records/"+uuid.NewString()+"/withdraw", fields{"reason": "r"})

	for filter, n := range map[string]int{
		"": 4, "?source_id=" + other: 0, "?status=withdrawn": 1, "?status=in_force": 2, "?edition_id=" + e: 4, "?edition_id=" + foreign: 0,
	} {
		if l := listOf(b, "/v1/admin/permission-records"+filter); len(l) != n {
			t.Errorf("%q: %d records, want %d", filter, len(l), n)
		}
	}

	// Nobody changes what was written, not even a program with a fault.
	for name, sql := range map[string]string{
		"the end":            `UPDATE permission_records SET valid_until = valid_until + 1`,
		"the uses":           `UPDATE permission_records SET uses = '{storage}'`,
		"the withdrawal":     `UPDATE permission_records SET withdrawn_at = NULL, withdrawn_reason = '' WHERE withdrawn_at IS NOT NULL`,
		"its reason":         `UPDATE permission_records SET withdrawn_reason = 'x' WHERE withdrawn_at IS NOT NULL`,
		"more than one":      `UPDATE permission_records SET withdrawn_at = NOW(), withdrawn_reason = 'x', credit = 'x' WHERE withdrawn_at IS NULL`,
		"deleting it":        `DELETE FROM permission_records`,
		"the scope":          `UPDATE permission_scope SET edition_id = edition_id`,
		"deleting the scope": `DELETE FROM permission_scope`,
		"a wider scope": `INSERT INTO permission_scope (record_id, source_id, edition_id)
			SELECT s.record_id, s.source_id, e.id FROM permission_scope s, editions e WHERE e.source_id = s.source_id AND e.id <> s.edition_id`,
	} {
		if name == "a wider scope" {
			newEdition(b, s, "a-third")
		}
		if _, err := a.Pool.Exec(t.Context(), sql); err == nil {
			t.Errorf("%s can be changed", name)
		}
	}

	// Somebody who leaves takes their name along, and nothing else.
	a.Exec(`DELETE FROM users WHERE email = $1`, admin)
	if n := a.Count(`SELECT COUNT(*) FROM permission_records WHERE created_by IS NULL AND withdrawn_by IS NULL`); n != 4 {
		t.Errorf("%d records without a user, want all 4", n)
	}
}

func TestPermissionsThatEndSoon(t *testing.T) {
	a, b := staff(t)
	n := 0
	var s string
	source := func() string { // one for each case: what another record goes on to allow does not end
		n++
		s = approvedSource(b, fmt.Sprintf("s%d", n))
		return s
	}
	want := []string{}
	for _, days := range []int{0, 59, 60} {
		want = append(want, permit(b, source(), fields{"valid_until": inDays(days)})["id"].(string))
	}
	want = append(want, permit(b, source(), fields{"valid_from": inDays(5), "valid_until": inDays(20)})["id"].(string)) // has not begun
	permit(b, source(), fields{"valid_until": inDays(61)})
	permit(b, source(), fields{"valid_until": inDays(-1)})
	gone := permit(b, source(), fields{"valid_until": inDays(10)})["id"].(string)
	b.Send(200, "POST", "/v1/admin/permission-records/"+gone+"/withdraw", fields{"reason": "r"})
	renewed := permit(b, source(), fields{"valid_until": inDays(10)})["id"]
	permit(b, s, fields{"follows_id": renewed, "valid_from": inDays(11)})
	gap := permit(b, source(), fields{"valid_until": inDays(10)})["id"].(string) // a day is missing between the two
	permit(b, s, fields{"follows_id": gap, "valid_from": inDays(12)})
	broken := permit(b, source(), nil)["id"].(string) // ends when the next one should begin, which was withdrawn
	never := permit(b, s, fields{"follows_id": broken, "valid_from": inDays(30)})["id"].(string)
	b.Send(200, "POST", "/v1/admin/permission-records/"+never+"/withdraw", fields{"reason": "r"})
	want = append(want, gap, broken)
	permit(b, source(), fields{"valid_until": inDays(10)}) // and another record beside it that allows the same
	permit(b, s, fields{"uses": []string{"text_display", "storage"}})

	// One that follows and allows less hides nothing: neither a use, nor a country, nor an Edition.
	narrower := func(old, next fields) fields {
		id := permit(b, s, with(fields{"valid_until": inDays(10)}, old))["id"].(string)
		permit(b, s, with(fields{"follows_id": id, "valid_from": inDays(11)}, next))
		want = append(want, id)
		return b.Send(200, "GET", "/v1/admin/permission-records/"+id, nil)
	}
	source()
	r := narrower(fields{"uses": []string{"text_display", "storage"}}, fields{"uses": []string{"storage"}, "worldwide": false, "countries": []string{"FR"}})
	if got := fmt.Sprint(r["ending"]); r["days_left"] != 10.0 || got !=
		"[map[countries:[] edition_id:<nil> reciter_id:<nil> use:storage] map[countries:[] edition_id:<nil> reciter_id:<nil> use:text_display]]" {
		t.Errorf("another use, and one country: %v %s", r["days_left"], got)
	}
	source()
	r = narrower(fields{"worldwide": false, "countries": []string{"DE", "FR", "GB"}}, fields{"worldwide": false, "countries": []string{"FR"}})
	if got := fmt.Sprint(r["ending"]); got != "[map[countries:[DE GB] edition_id:<nil> reciter_id:<nil> use:text_display]]" {
		t.Errorf("fewer countries: %s", got)
	}
	source()
	one, two := newEdition(b, s, "one"), newEdition(b, s, "two")
	r = narrower(fields{"whole_source": false, "edition_ids": []string{one, two}}, fields{"whole_source": false, "edition_ids": []string{one}})
	if got := fmt.Sprint(r["ending"]); got != "[map[countries:[] edition_id:"+two+" reciter_id:<nil> use:text_display]]" {
		t.Errorf("one Edition less: %s", got)
	}
	source()
	r = narrower(nil, fields{"only_while_text_is_latest": true}) // older texts are not allowed any more
	if r["days_left"] != 10.0 {
		t.Errorf("only for the latest text: %v", r)
	}

	var got []string
	for _, r := range listOf(b, "/v1/admin/permission-records?ending_within=60&limit=100") {
		got = append(got, r["id"].(string))
	}
	slices.Sort(want)
	slices.Sort(got)
	if !slices.Equal(got, want) {
		t.Errorf("ending: %v, want %v", got, want)
	}

	var svc *catalog.Service
	a.Process(fx.Populate(&svc))
	for range 2 { // a job may run twice
		if err := svc.NoticePermissions(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	rows := a.Rows(`SELECT actor_kind, changes::TEXT FROM audit_log WHERE action = 'permission_record.ending'`)
	if len(rows) != 1 || rows[0][0] != "system" {
		t.Fatalf("%d notices on one day: %v", len(rows), rows)
	}
	for _, id := range want {
		if !strings.Contains(rows[0][1], id) {
			t.Errorf("%s is not in the notice", id)
		}
	}
	if strings.Count(rows[0][1], "permission_record_id") != len(want) {
		t.Errorf("too much in the notice: %s", rows[0][1])
	}
}

func TestTheNoticeIsQueuedEachDay(t *testing.T) {
	a := apptest.Start(t)
	var told atomic.Int32
	a.Process(queue.Worker, fx.Decorate(func() catalog.Withdrawals { return spy{told: &told} }))
	eventually(t, "the job of the day is done", func() bool {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'permission_notice' AND state = 'completed'`) == 1
	})
	if told.Load() != 1 {
		t.Errorf("Withdrawals heard %d times that a day has passed", told.Load())
	}
}

func TestDocumentsOfPermissions(t *testing.T) {
	a, b := staff(t)
	s := newSource(b, "example-press")
	at := "/v1/admin/sources/" + s + "/permission-documents"
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewGray(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	mail := []byte("From: a@example.org\r\nDate: Mon, 01 Dec 2026 10:00:00 +0000\r\nSubject: Yes\r\n\r\nYou may.\r\n")
	for contentType, file := range map[string][]byte{"application/pdf": letter, "image/png": picture.Bytes(), "message/rfc822": mail} {
		first := b.Upload(201, at, file)
		if again := b.Upload(201, at, file); first["content_type"] != contentType || again["document"] != first["document"] || first["bytes"] != float64(len(file)) {
			t.Errorf("%s: %v, then %v", contentType, first, again)
		}
	}
	for name, file := range map[string][]byte{
		"nothing": {}, "a text": []byte("You may."), "a page": []byte("<html><script>alert(1)</script></html>"), "half a PDF": []byte("%PDF-1.7\nyou"),
		"a drawing": []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`), "an archive": []byte("PK\x03\x04"), "a mail with a program": append(slices.Clone(mail), 0, 1),
	} {
		if p := b.Upload(422, at, file); p["code"] != "document_unusable" {
			t.Errorf("%s: %v", name, p)
		}
	}
	var large bytes.Buffer
	if err := png.Encode(&large, image.NewGray(image.Rect(0, 0, 40_001, 1_000))); err != nil {
		t.Fatal(err)
	}
	for name, file := range map[string][]byte{
		"only the head of a picture": picture.Bytes()[:33], "half a picture": picture.Bytes()[:picture.Len()-20], "a picture of 40,001,000 points": large.Bytes(),
		"a mail from nobody": []byte("Date: Mon, 01 Dec 2026 10:00:00 +0000\r\n\r\nYou may.\r\n"), "a mail of no day": []byte("From: a@example.org\r\n\r\nYou may.\r\n"),
	} {
		if p := b.Upload(422, at, file); p["code"] != "document_unusable" {
			t.Errorf("%s: %v", name, p)
		}
	}
	most := make([]byte, 20<<20)
	copy(most, "%PDF-1.7")
	copy(most[len(most)-6:], "%%EOF\n")
	b.Upload(201, at, most)
	if p := b.Upload(413, at, append(most, '\n')); p["code"] != "document_too_large" {
		t.Errorf("%v", p)
	}

	r := permit(b, s, fields{"document_name": "\u202e Lett\ner\u2028 “é”.exe\x07"})
	if r["document_name"] != "Letter “é”.exe" {
		t.Errorf("the name is %q", r["document_name"])
	}
	link := b.Send(200, "GET", "/v1/admin/permission-records/"+r["id"].(string)+"/document", nil)
	if cache := b.Header.Get("Cache-Control"); !strings.Contains(cache, "no-store") {
		t.Errorf("the address may be cached: %q", cache)
	}
	if ends, err := time.Parse(time.RFC3339, link["expires_at"].(string)); err != nil || time.Until(ends) > 5*time.Minute || time.Until(ends) < 4*time.Minute {
		t.Errorf("it ends at %v, %v", link["expires_at"], err)
	}
	res, err := http.Get(link["url"].(string))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	if got, _ := io.ReadAll(res.Body); !bytes.Equal(got, letter) || res.Header.Get("Content-Type") != "application/pdf" {
		t.Errorf("%d %q of %q", res.StatusCode, got, res.Header.Get("Content-Type"))
	}
	// It is saved, and never shown as a page, under a name that says what it is.
	if how, params, err := mime.ParseMediaType(res.Header.Get("Content-Disposition")); err != nil || how != "attachment" || params["filename"] != "Letter “é”.exe.pdf" {
		t.Errorf("it comes as %q", res.Header.Get("Content-Disposition"))
	}
	bare, _, _ := strings.Cut(link["url"].(string), "?")
	if res, err := http.Get(bare); err != nil || res.StatusCode != 403 {
		t.Errorf("without a signature: %v, %v", res.StatusCode, err)
	}

	// Seeing a permission is not seeing its document.
	viewer := a.SignUp(email, password)
	a.Grant(email, "Viewers", "source:view")
	if r := viewer.Send(200, "GET", "/v1/admin/permission-records/"+r["id"].(string), nil); r["document_name"] != "Letter “é”.exe" {
		t.Errorf("%v", r)
	}
	viewer.Refused(403, "insufficient_permissions", "GET", "/v1/admin/permission-records/"+r["id"].(string)+"/document", nil)
	viewer.Upload(403, at, letter)
}

func TestWithoutTheStoreAPermissionWaits(t *testing.T) {
	a := apptest.Start(t) // without storagetest.Env
	b := a.SignUp(admin, password)
	a.Grant(admin, "Catalog", catalogPermissions...)
	s := newSource(b, "example-press")
	if p := b.Upload(503, "/v1/admin/sources/"+s+"/permission-documents", letter); p["code"] != "files_unavailable" || b.Header.Get("Retry-After") == "" {
		t.Errorf("%v", p)
	}
}

func TestCountryBlocks(t *testing.T) {
	_, b := staff(t)
	s := approvedSource(b, "example-press")
	e := newEdition(b, s, "the-meanings")
	at := "/v1/admin/country-blocks"
	one := b.Send(201, "POST", at, fields{"source_id": s, "country": "FR", "reason": "A court said so."})
	if one["edition_id"] != nil || one["source_id"] != s || one["reason"] != "A court said so." || one["created_by_name"] != "Amina" {
		t.Errorf("%v", one)
	}
	b.Send(201, "POST", at, fields{"edition_id": e, "country": "FR", "reason": "r"})
	b.Refused(409, "already_blocked", "POST", at, fields{"source_id": s, "country": "FR", "reason": "r"})
	b.Refused(409, "already_blocked", "POST", at, fields{"edition_id": e, "country": "FR", "reason": "r"})
	for _, bad := range []fields{
		{"country": "FR", "reason": "r"}, {"source_id": s, "edition_id": e, "country": "DE", "reason": "r"}, {"source_id": s, "country": "UK", "reason": "r"},
		{"source_id": s, "country": "de", "reason": "r"}, {"source_id": s, "country": "XX", "reason": "r"}, {"source_id": s, "country": "DE", "reason": " "},
		{"source_id": uuid.NewString(), "country": "DE", "reason": "r"}, {"edition_id": uuid.NewString(), "country": "DE", "reason": "r"},
	} {
		b.Refused(422, "validation_failed", "POST", at, bad)
	}
	for filter, n := range map[string]int{"": 2, "?country=FR": 2, "?country=DE": 0, "?source_id=" + s: 1, "?edition_id=" + e: 1} {
		if l := listOf(b, at+filter); len(l) != n {
			t.Errorf("%q: %d blocks, want %d", filter, len(l), n)
		}
	}
	b.Send(204, "DELETE", at+"/"+one["id"].(string), nil)
	b.Refused(404, "country_block_not_found", "DELETE", at+"/"+one["id"].(string), nil)
	if l := listOf(b, at); len(l) != 1 {
		t.Errorf("%v", l)
	}
}

type spy struct {
	told  *atomic.Int32
	fails *atomic.Bool
}

func (s spy) Check(ctx context.Context, tx db.Tx) error {
	s.told.Add(1)
	if s.fails != nil && s.fails.Load() {
		return errors.New("no")
	}
	_, err := tx.GetInstallation(ctx) // in the transaction of the change, which is still open
	return err
}

// Every operation of the catalog that writes is listed here. One that is new has to be added,
// and each has to tell Withdrawals and the audit log, once, in its own transaction.
func TestEveryChangeIsToldAndLogged(t *testing.T) {
	var told atomic.Int32
	var fails atomic.Bool
	a, b := staff(t, fx.Decorate(func() catalog.Withdrawals { return spy{&told, &fails} }))
	s := newSource(b, "example-press")
	e := newEdition(b, s, "the-meanings")
	hasText(t, a, e)
	tr := b.Send(200, "GET", "/v1/admin/editions/"+e, nil)["translator_id"].(string)
	l := b.Send(201, "POST", "/v1/admin/languages", fields{"tag": "nl", "name_native": "Nederlands", "name_english": "Dutch", "direction": "ltr"})["id"].(string)
	r := permit(b, s, nil)["id"].(string)
	c := b.Send(201, "POST", "/v1/admin/country-blocks", fields{"source_id": s, "country": "FR", "reason": "r"})["id"].(string)
	why := fields{"reason": "r"}

	steps := []struct {
		operation, action, path string
		body                    any
	}{
		{"create-language", "language.create", "/languages", fields{"tag": "de", "name_native": "Deutsch", "name_english": "German", "direction": "ltr"}},
		{"update-language", "language.update", "/languages/" + l, fields{"name_english": "Netherlandic"}},
		{"disable-language", "language.disable", "/languages/" + l + "/disable", nil},
		{"enable-language", "language.enable", "/languages/" + l + "/enable", nil},
		{"create-source", "source.create", "/sources", fields{"slug": "s", "name": "N", "kind": "institution", "url": "https://example.org"}},
		{"update-source", "source.update", "/sources/" + s, fields{"name": "Example Press Ltd"}},
		{"refuse-source", "source.refuse", "/sources/" + s + "/refuse", why},
		{"approve-source", "source.approve", "/sources/" + s + "/approve", fields{"criteria": met, "reason": "r"}},
		{"create-permission-record", "permission_record.create", "/sources/" + s + "/permission-records", permission(b, s, nil)},
		{"withdraw-permission-record", "permission_record.withdraw", "/permission-records/" + r + "/withdraw", why},
		{"create-translator", "translator.create", "/translators", fields{"language_id": l, "name": "N"}},
		{"update-translator", "translator.update", "/translators/" + tr, fields{"name": "Another"}},
		{"disable-translator", "translator.disable", "/translators/" + tr + "/disable", nil},
		{"enable-translator", "translator.enable", "/translators/" + tr + "/enable", nil},
		{"create-edition", "edition.create", "/editions", fields{"slug": "x", "translator_id": tr, "source_id": s, "title": "T"}},
		{"update-edition", "edition.update", "/editions/" + e, fields{"title": "Another"}},
		{"show-edition-in-demo", "edition.demo", "/editions/" + e + "/demo", nil},
		{"publish-edition", "edition.publish", "/editions/" + e + "/publish", nil},
		{"disable-edition", "edition.disable", "/editions/" + e + "/disable", nil},
		{"enable-edition", "edition.enable", "/editions/" + e + "/enable", nil},
		{"create-country-block", "country_block.create", "/country-blocks", fields{"edition_id": e, "country": "DE", "reason": "r"}},
		{"delete-country-block", "country_block.delete", "/country-blocks/" + c, nil},
		{"withdraw-source", "source.withdraw", "/sources/" + s + "/withdraw", why},
		{"purge-source", "source.purge", "/sources/" + s + "/purge", fields{"slug": "example-press"}},
	}
	// The first two store a file that belongs to nothing yet. The texts have a test of their own.
	listed := []string{"upload-permission-document", "upload-text-mapping", "import-text"}
	for operation := range decisionsAboutTexts {
		listed = append(listed, operation)
	}
	methods := map[string]string{}
	for _, step := range steps {
		listed = append(listed, step.operation)
	}
	doc, err := program.OpenAPI()
	if err != nil {
		t.Fatal(err)
	}
	var d struct {
		Paths map[string]map[string]struct {
			OperationID string   `json:"operationId"`
			Tags        []string `json:"tags"`
		} `json:"paths"`
	}
	if err := json.Unmarshal(doc, &d); err != nil {
		t.Fatal(err)
	}
	for _, ops := range d.Paths {
		for method, op := range ops {
			if method != "get" && slices.Contains(op.Tags, "catalog") {
				methods[op.OperationID] = strings.ToUpper(method)
				if !slices.Contains(listed, op.OperationID) {
					t.Errorf("%s changes something and is not listed here", op.OperationID)
				}
			}
		}
	}

	a.StopWorker() // the job of the purge writes into the audit log as well
	everything := `SELECT md5(string_agg(t, '')) FROM (
		SELECT x::TEXT AS t FROM languages x UNION ALL SELECT x::TEXT FROM sources x UNION ALL SELECT x::TEXT FROM permission_records x
		UNION ALL SELECT x::TEXT FROM permission_scope x UNION ALL SELECT x::TEXT FROM translators x UNION ALL SELECT x::TEXT FROM editions x
		UNION ALL SELECT x::TEXT FROM country_blocks x UNION ALL SELECT x::TEXT FROM audit_log x UNION ALL SELECT 'job' FROM river_job WHERE kind = 'source_purge_files' ORDER BY 1) y`
	for _, step := range steps {
		// Without Withdrawals nothing happens at all.
		before := a.Rows(everything)[0][0]
		fails.Store(true)
		if status, p := b.Do(methods[step.operation], "/v1/admin"+step.path, step.body); status != 500 {
			t.Errorf("%s: %d %v, though Withdrawals failed", step.operation, status, p)
		}
		if a.Rows(everything)[0][0] != before {
			t.Errorf("%s left something behind", step.operation)
		}
		fails.Store(false)

		logged := a.Count(`SELECT COUNT(*) FROM audit_log`)
		told.Store(0)
		if status, p := b.Do(methods[step.operation], "/v1/admin"+step.path, step.body); status >= 300 {
			t.Fatalf("%s: %d %v", step.operation, status, p)
		}
		if told.Load() != 1 {
			t.Errorf("%s told Withdrawals %d times", step.operation, told.Load())
		}
		if n := a.Count(`SELECT COUNT(*) FROM audit_log`) - logged; n != 1 {
			t.Errorf("%s wrote %d rows into the audit log", step.operation, n)
		}
		if n := a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = $1 AND actor_user_id IS NOT NULL AND subject_id IS NOT NULL
			AND subject_type = split_part($1, '.', 1) AND changes <> '{}' AND created_at = (SELECT MAX(created_at) FROM audit_log)`, step.action); n != 1 {
			t.Errorf("%s did not log %s", step.operation, step.action)
		}
	}
	// What changes nothing is not told.
	told.Store(0)
	logged := a.Count(`SELECT COUNT(*) FROM audit_log`)
	b.Send(200, "POST", "/v1/admin/languages/"+l+"/enable", nil)
	b.Send(200, "PATCH", "/v1/admin/translators/"+tr, fields{"name": "Another"})
	if told.Load() != 0 || a.Count(`SELECT COUNT(*) FROM audit_log`) != logged {
		t.Error("a change that is none was logged")
	}
}

func TestTheAuditLogSaysWhatWasBefore(t *testing.T) {
	a, b := staff(t)
	s := newSource(b, "example-press")
	b.Send(200, "PATCH", "/v1/admin/sources/"+s, fields{"name": "Example House", "kind": "publisher"})
	r := permit(b, s, nil)["id"].(string)
	c := b.Send(201, "POST", "/v1/admin/country-blocks", fields{"source_id": s, "country": "FR", "reason": "why"})["id"].(string)
	b.Send(204, "DELETE", "/v1/admin/country-blocks/"+c, nil)
	changes := func(action string) fields {
		t.Helper()
		var out fields
		if err := json.Unmarshal([]byte(a.Rows(`SELECT changes::TEXT FROM audit_log WHERE action = '` + action + `'`)[0][0]), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	if got := changes("source.update"); len(got) != 1 || fmt.Sprint(got["name"]) != "map[from:Example Press to:Example House]" {
		t.Errorf("update: %v", got)
	}
	if got := changes("source.create"); fmt.Sprint(got["slug"]) != "map[from:<nil> to:example-press]" {
		t.Errorf("create: %v", got)
	}
	if got := changes("country_block.delete"); fmt.Sprint(got["reason"]) != "map[from:why to:<nil>]" {
		t.Errorf("delete: %v", got)
	}
	if got := changes("permission_record.create"); fmt.Sprint(got["credit"]) != "map[from:<nil> to:© Example Press]" || strings.Contains(fmt.Sprint(got), "you may") {
		t.Errorf("record %s: %v", r, got)
	}
}

// Two at once: one of them is told that somebody was first, and nothing is lost.
func TestTwoAdminsAtOnce(t *testing.T) {
	a, b := staff(t)
	other := a.SignUp(email, password)
	a.Grant(email, "Others", catalogPermissions...)
	atOnce := func(requests ...func() (int, fields)) []string {
		var wg sync.WaitGroup
		out := make([]string, len(requests))
		for i, send := range requests {
			wg.Go(func() {
				status, p := send()
				out[i] = fmt.Sprint(status, " ", p["code"])
			})
		}
		wg.Wait()
		slices.Sort(out)
		return out
	}
	for i := range 8 {
		s := newSource(b, fmt.Sprintf("s%d", i))
		at := "/v1/admin/sources/" + s
		// Two decisions: after the first, the other one does not fit any more.
		got := atOnce(func() (int, fields) { return b.Do("POST", at+"/refuse", fields{"reason": "r"}) },
			func() (int, fields) { return other.Do("POST", at+"/refuse", fields{"reason": "other"}) })
		if !slices.Equal(got, []string{"200 <nil>", "409 wrong_state"}) {
			t.Errorf("two decisions: %v", got)
		}
		b.Send(200, "POST", at+"/approve", fields{"criteria": met, "reason": "r"})
		// The same permission, changed twice.
		old := permit(b, s, nil)["id"].(string)
		one, two := permission(b, s, fields{"follows_id": old}), permission(b, s, fields{"follows_id": old, "uses": []string{"storage"}})
		got = atOnce(func() (int, fields) { return b.Do("POST", at+"/permission-records", one) },
			func() (int, fields) { return other.Do("POST", at+"/permission-records", two) })
		if !slices.Equal(got, []string{"201 <nil>", "409 permission_followed_already"}) {
			t.Errorf("two changes of a permission: %v", got)
		}
		got = atOnce(func() (int, fields) {
			return b.Do("POST", "/v1/admin/permission-records/"+old+"/withdraw", fields{"reason": "a"})
		},
			func() (int, fields) {
				return other.Do("POST", "/v1/admin/permission-records/"+old+"/withdraw", fields{"reason": "b"})
			})
		if !slices.Equal(got, []string{"200 <nil>", "409 permission_withdrawn"}) {
			t.Errorf("two withdrawals: %v", got)
		}
		// Two fields of one Source: both changes stay.
		got = atOnce(func() (int, fields) { return b.Do("PATCH", at, fields{"name": "New"}) },
			func() (int, fields) { return other.Do("PATCH", at, fields{"url": "https://new.example"}) })
		if s := b.Send(200, "GET", at, nil); !slices.Equal(got, []string{"200 <nil>", "200 <nil>"}) || s["name"] != "New" || s["url"] != "https://new.example" {
			t.Errorf("two fields: %v, %v", got, s)
		}
	}
	translator := "/v1/admin/translators/" + b.Send(201, "POST", "/v1/admin/translators", fields{"language_id": idOfLanguage(b, "fr"), "name": "N"})["id"].(string)
	for i := range 20 {
		name, bio := fmt.Sprintf("Name %d", i), fmt.Sprintf("Bio %d", i)
		atOnce(func() (int, fields) { return b.Do("PATCH", translator, fields{"name": name}) },
			func() (int, fields) { return other.Do("PATCH", translator, fields{"bio": bio}) })
		if one := b.Send(200, "GET", translator, nil); one["name"] != name || one["bio"] != bio {
			t.Fatalf("one of two changes of a Translator is lost: %v", one)
		}
	}
	if n := a.Count(`SELECT COUNT(*) FROM audit_log WHERE action IN ('source.refuse', 'permission_record.withdraw')`); n != 16 {
		t.Errorf("%d rows in the audit log, want 16", n)
	}
}

func TestPurgingASource(t *testing.T) {
	a, b := staff(t)
	s, other := approvedSource(b, "example-press"), approvedSource(b, "other")
	e, foreign := newEdition(b, s, "the-meanings"), newEdition(b, other, "of-the-other")
	r := permit(b, s, nil)["id"].(string)
	kept := permit(b, other, nil)["id"].(string)
	hasText(t, a, e)
	hasText(t, a, foreign)
	b.Send(200, "POST", "/v1/admin/editions/"+e+"/publish", nil)
	b.Send(200, "POST", "/v1/admin/editions/"+foreign+"/publish", nil)
	put := func(bucket storage.Bucket, key string) {
		t.Helper()
		f, err := storage.Receive(strings.NewReader(key), 1000)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = f.Close() }()
		if err := a.JobFiles.Put(t.Context(), bucket, key, f, storage.PutOptions{}); err != nil {
			t.Fatal(err)
		}
	}
	mine, theirs := catalog.TextFiles(uuid.MustParse(e)), catalog.TextFiles(uuid.MustParse(foreign))
	put(storage.Private, mine+"original.csv")
	put(storage.Private, mine+"v2/original.csv")
	put(storage.Public, mine+"served")
	put(storage.Private, theirs+"original.csv")

	at := "/v1/admin/sources/" + s
	b.Refused(409, "wrong_state", "GET", at+"/purge", nil)
	b.Refused(409, "wrong_state", "POST", at+"/purge", fields{"slug": "example-press"})
	b.Send(200, "POST", at+"/withdraw", fields{"reason": "They declined."})
	show := b.Send(200, "GET", at+"/purge", nil)
	if show["files"] != 3.0 || show["bytes"] == 0.0 || fmt.Sprint(show["tables"]) !=
		"[map[effect:deleted rows:0 table:reciter_surahs] map[effect:deleted rows:0 table:audio_checks] map[effect:deleted rows:0 table:audio_clearings] map[effect:deleted rows:0 table:audio_openings] map[effect:deleted rows:0 table:listening_checks] map[effect:deleted rows:0 table:audio_files] map[effect:deleted rows:0 table:audio_uploads] map[effect:deleted rows:0 table:surah_comparisons] map[effect:deleted rows:0 table:segments] map[effect:deleted rows:0 table:import_checks] map[effect:deleted rows:1 table:text_versions]"+
			" map[effect:withdrawn rows:1 table:permission_records] map[effect:withdrawn rows:0 table:voice_confirmations] map[effect:disabled rows:0 table:reciters] map[effect:disabled rows:1 table:editions]]" {
		t.Errorf("what would go: %v", show)
	}
	if one := b.Send(200, "GET", "/v1/admin/editions/"+e, nil); one["state"] != "published" {
		t.Error("the look changed something")
	}
	for _, slug := range []string{"", "other", "Example-Press", "example-press "} {
		b.Refused(422, "slug_mismatch", "POST", at+"/purge", fields{"slug": slug})
	}
	// A job of a Source that nobody asked to purge deletes nothing.
	if _, err := a.Pool.Exec(t.Context(), `INSERT INTO river_job (kind, args, max_attempts, state, queue, priority)
		VALUES ('source_purge_files', jsonb_build_object('source_id', $1::TEXT), 3, 'available', 'default', 1)`, s); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the job is refused", func() bool {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'source_purge_files' AND state = 'cancelled'`) == 1
	})
	if show := b.Send(200, "GET", at+"/purge", nil); show["files"] != 3.0 {
		t.Errorf("files are gone and nobody asked: %v", show)
	}

	// It is asked for, and its job gets lost. Until the files are gone it is not finished.
	a.StopWorker()
	logged := a.Count(`SELECT COUNT(*) FROM audit_log`)
	if one := b.Send(200, "POST", at+"/purge", fields{"slug": "example-press"}); one["purge_asked_at"] == nil || one["purged_at"] != nil || one["name"] != "Example Press" {
		t.Errorf("asked for: %v", one)
	}
	if n := a.Count(`SELECT COUNT(*) FROM audit_log`) - logged; n != 1 {
		t.Errorf("%d rows in the audit log", n)
	}
	queued := func() int {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'source_purge_files' AND state = 'available'`)
	}
	if queued() != 1 {
		t.Errorf("%d jobs", queued())
	}
	b.Send(200, "POST", at+"/purge", fields{"slug": "example-press"})
	if queued() != 1 {
		t.Errorf("%d jobs after it was asked for twice", queued())
	}
	a.Exec(`UPDATE river_job SET state = 'discarded', finalized_at = NOW() WHERE kind = 'source_purge_files' AND state = 'available'`)
	if show := b.Send(200, "GET", at+"/purge", nil); show["files"] != 3.0 || show["source"].(fields)["purged_at"] != nil {
		t.Errorf("the look after the job was lost: %v", show)
	}
	refusedNow := func() {
		t.Helper()
		b.Refused(409, "source_purged", "POST", at+"/approve", fields{"criteria": met, "reason": "r"})
		b.Refused(409, "source_purged", "POST", "/v1/admin/editions/"+e+"/enable", nil)
		if p := b.Upload(409, at+"/permission-documents", letter); p["code"] != "source_purged" {
			t.Errorf("%v", p)
		}
		tr := b.Send(200, "GET", "/v1/admin/editions/"+e, nil)["translator_id"]
		b.Refused(409, "source_purged", "POST", "/v1/admin/editions", fields{"slug": "new", "translator_id": tr, "source_id": s, "title": "T"})
		doc := fields{"document": b.Upload(201, "/v1/admin/sources/"+other+"/permission-documents", letter)["document"]}
		b.Refused(409, "source_purged", "POST", at+"/permission-records", with(permission(b, other, nil), doc))
		b.Refused(409, "source_purged", "POST", "/v1/admin/country-blocks", fields{"source_id": s, "country": "FR", "reason": "r"})
		b.Refused(409, "source_purged", "POST", "/v1/admin/country-blocks", fields{"edition_id": e, "country": "FR", "reason": "r"})
	}
	refusedNow()
	b.Refused(422, "slug_mismatch", "POST", at+"/purge", fields{"slug": "other"})
	b.Send(200, "POST", at+"/purge", fields{"slug": "example-press"}) // asked for again, and a new job
	if queued() != 1 {
		t.Errorf("%d jobs after it was asked for again", queued())
	}
	// That one is lost too, and the job of each day finds it.
	a.Exec(`DELETE FROM river_job WHERE kind = 'source_purge_files'`)
	var svc *catalog.Service
	stop := a.Process(fx.Populate(&svc))
	for range 2 {
		if err := svc.RestartPurges(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	if queued() != 1 {
		t.Errorf("%d jobs after that of the day", queued())
	}
	stop()
	a.Exec(`DELETE FROM river_job`)
	a.Process(queue.Worker) // a worker as it is, whose first job is that of the day
	files := func(folder string) (n int) {
		for _, bucket := range []storage.Bucket{storage.Private, storage.Public} {
			for _, err := range a.JobFiles.List(t.Context(), bucket, folder) {
				if err != nil {
					t.Fatal(err)
				}
				n++
			}
		}
		return n
	}
	eventually(t, "the purge is finished", func() bool { return b.Send(200, "GET", at, nil)["purged_at"] != nil })
	if n := files(mine); n != 0 {
		t.Errorf("%d files are left, and it says that all are gone", n)
	}
	if n := a.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'source.purge_finished' AND actor_kind = 'system'`); n != 1 {
		t.Errorf("%d rows say that it is finished", n)
	}
	if files(theirs) != 1 {
		t.Error("files of another Source are gone")
	}
	if one := b.Send(200, "GET", "/v1/admin/editions/"+e, nil); one["state"] != "disabled" || one["title"] != "The meanings" {
		t.Errorf("the Edition: %v", one)
	}
	if one := b.Send(200, "GET", "/v1/admin/permission-records/"+r, nil); one["status"] != "withdrawn" {
		t.Errorf("the permission: %v", one)
	}
	if files("permissions/"+s) != 1 {
		t.Error("the proof of what we were allowed is gone")
	}
	if b.Send(200, "GET", "/v1/admin/editions/"+foreign, nil)["state"] != "published" || b.Send(200, "GET", "/v1/admin/permission-records/"+kept, nil)["status"] != "in_force" {
		t.Error("another Source lost something")
	}

	// It is final.
	refusedNow()
	b.Refused(409, "source_purged", "POST", at+"/purge", fields{"slug": "example-press"})
	b.Refused(409, "source_purged", "GET", at+"/purge", nil)
	for _, sql := range []string{`UPDATE sources SET state = 'approved' WHERE slug = 'example-press'`, `UPDATE sources SET purged_at = NULL WHERE slug = 'example-press'`,
		`UPDATE sources SET purge_asked_at = NULL, purged_at = NULL WHERE slug = 'example-press'`, `UPDATE sources SET purged_at = NOW() WHERE slug = 'other'`} {
		if _, err := a.Pool.Exec(t.Context(), sql); err == nil {
			t.Errorf("possible: %s", sql)
		}
	}
}

// Whoever adds a table that belongs to a Source, straight or through others, has to say what
// a purge does with it.
func TestEveryTableOfASourceIsPurged(t *testing.T) {
	a := apptest.Start(t)
	listed := catalog.TablesOfASource()
	var there []string
	for _, row := range a.Rows(`WITH RECURSIVE hangs AS (
			SELECT 'sources'::REGCLASS::OID AS id
			UNION SELECT c.conrelid FROM pg_constraint c JOIN hangs h ON c.confrelid = h.id WHERE c.contype = 'f'
		) SELECT id::REGCLASS::TEXT FROM hangs WHERE id <> 'sources'::REGCLASS ORDER BY 1`) {
		there = append(there, row[0])
	}
	slices.Sort(listed)
	if len(there) < 4 || !slices.Equal(there, listed) {
		t.Errorf("tables that hang on a Source: %v, and a purge knows %v", there, listed)
	}
}

// SRC-16: the mode is written once, and a program with another one does not start.
func TestAnInstallationKeepsItsMode(t *testing.T) {
	a := apptest.Start(t)
	q := sqlcdb.New(a.Pool)
	for mode, ok := range map[string]bool{"public": true, "demo": false, "": false, "Public": false} {
		if err := catalog.Install(t.Context(), q, config.CatalogConfig{Mode: mode}); (err == nil) != ok {
			t.Errorf("a public database as %q: %v", mode, err)
		}
	}
	for _, sql := range []string{`UPDATE installation SET mode = 'demo'`, `DELETE FROM installation`, `TRUNCATE installation`, `INSERT INTO installation (one_row, mode) VALUES (FALSE, 'demo')`} {
		if _, err := a.Pool.Exec(t.Context(), sql); err == nil {
			t.Errorf("possible: %s", sql)
		}
	}
	if err := a.Starts(); err != nil {
		t.Errorf("with its own mode it does not start: %v", err)
	}
	t.Setenv("CATALOG_MODE", "demo")
	a.Exec(`UPDATE permissions SET description = 'not touched'`)
	if err := a.Starts(); err == nil || !strings.Contains(err.Error(), "CATALOG_MODE") {
		t.Errorf("a demo program on a public database: %v", err)
	}
	if n := a.Count(`SELECT COUNT(*) FROM permissions WHERE description IS DISTINCT FROM 'not touched'`); n != 0 {
		t.Errorf("it wrote %d permissions before it stopped", n)
	}
	t.Setenv("CATALOG_MODE", "test")
	if err := a.Starts(); err == nil {
		t.Error("a mode that there is not")
	}
	// A database that does not say: only the migration may write it.
	t.Setenv("CATALOG_MODE", "public")
	set := func(sql string) {
		t.Helper()
		if err := pgx.BeginFunc(t.Context(), a.Pool, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `SET LOCAL session_replication_role = replica; `+sql)
			return err
		}); err != nil {
			t.Fatal(err)
		}
	}
	set(`DELETE FROM installation`)
	if err := a.Starts(); err == nil || !strings.Contains(err.Error(), "migrate:up") {
		t.Errorf("on a database that does not say: %v", err)
	}
	if err := errors.Join(catalog.Install(t.Context(), q, config.CatalogConfig{Mode: "public"}), a.Starts()); err != nil {
		t.Error(err)
	}
}
