//go:build integration

package app_test

import (
	"fmt"
	"net/url"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/apptest"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
)

func mark(b *apptest.Browser, surah, ayah int, more fields) string {
	body := fields{"surah": surah, "ayah": ayah}
	for k, v := range more {
		body[k] = v
	}
	return b.Send(201, "POST", "/v1/me/bookmarks", body)["id"].(string)
}

func category(b *apptest.Browser, name string) string {
	return b.Send(201, "POST", "/v1/me/bookmark-categories", fields{"name": name})["id"].(string)
}

func ids(page fields) []string {
	out := []string{}
	for _, item := range page["items"].([]any) {
		out = append(out, item.(fields)["id"].(string))
	}
	return out
}

func same(t *testing.T, what string, got []string, want ...string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Errorf("%s: %v, want %v", what, got, want)
	}
}

func TestBookmarks(t *testing.T) {
	a := startWithText(t)
	b := a.SignUp("amina@b.test", password)

	// Stored as typed, markup and blanks included, and handed out as source (BM-4, BM-15).
	const note = "  **a** <script>alert(1)</script>\r\n\t- b  "
	first := mark(b, 1, 1, fields{"note_md": note, "category_ids": []string{}})
	got := b.Send(200, "GET", "/v1/me/bookmarks/"+first, nil)
	if got["note_md"] != note || got["surah"] != 1.0 || got["ayah"] != 1.0 || len(got["category_ids"].([]any)) != 0 {
		t.Errorf("%v", got)
	}
	if c := b.Header.Get("Cache-Control"); c != "private, no-store" {
		t.Errorf("a cache may keep it: %q", c)
	}
	second := mark(b, 1, 1, nil) // BM-3
	third := mark(b, 2, 286, nil)
	if _, there := b.Send(200, "GET", "/v1/me/bookmarks/"+second, nil)["note_md"]; there {
		t.Error("a note where there is none")
	}
	same(t, "newest first", ids(b.Send(200, "GET", "/v1/me/bookmarks", nil)), third, second, first)

	patience, hope := category(b, "Patience"), category(b, "Hope")
	path := "/v1/me/bookmarks/" + first
	got = b.Send(200, "PATCH", path, fields{"category_ids": []string{patience, hope, patience}})
	if got["note_md"] != note || len(got["category_ids"].([]any)) != 2 {
		t.Errorf("after tagging: %v", got)
	}
	if got["updated_at"] == got["created_at"] {
		t.Error("updated_at did not move")
	}
	got = b.Send(200, "PATCH", path, fields{"note_md": "other"})
	if got["note_md"] != "other" || len(got["category_ids"].([]any)) != 2 {
		t.Errorf("after a new note: %v", got)
	}
	got = b.Send(200, "PATCH", path, fields{"note_md": "", "category_ids": []string{hope}})
	if _, there := got["note_md"]; there || fmt.Sprint(got["category_ids"]) != "["+hope+"]" {
		t.Errorf("after taking the note away: %v", got)
	}
	// Moving a bookmark is not offered, and neither is giving it away.
	for _, field := range []string{"surah", "ayah", "user_id"} {
		b.Refused(422, "validation_failed", "PATCH", path, fields{field: 2})
	}

	b.Send(204, "DELETE", path, nil)
	b.Refused(404, "bookmark_not_found", "GET", path, nil)
	b.Refused(404, "bookmark_not_found", "DELETE", path, nil)
	b.Refused(404, "bookmark_not_found", "PATCH", path, fields{"note_md": "x"})
	b.Refused(404, "bookmark_not_found", "PATCH", path, fields{})
	if len(b.Send(200, "GET", "/v1/me/bookmark-categories", nil)["items"].([]any)) != 2 {
		t.Error("a category went with the bookmark")
	}
}

func TestWhatABookmarkMayHold(t *testing.T) {
	a := startWithText(t)
	b := a.SignUp("amina@b.test", password)
	const path = "/v1/me/bookmarks"
	for ayah, known := range map[[2]int]bool{{1, 7}: true, {1, 8}: false, {2, 286}: true, {114, 6}: true, {114, 7}: false, {108, 4}: false} {
		status, out := b.Do("POST", path, fields{"surah": ayah[0], "ayah": ayah[1]})
		if known != (status == 201) || !known && (status != 422 || out["code"] != "ayah_unknown") {
			t.Errorf("%v: %d %v", ayah, status, out)
		}
	}
	for _, ayah := range [][2]int{{0, 1}, {115, 1}, {1, 0}, {2, 287}, {-1, 1}} {
		b.Refused(422, "validation_failed", "POST", path, fields{"surah": ayah[0], "ayah": ayah[1]})
	}
	// Bytes count, not letters: 1,024 of two bytes fit, and one more does not.
	two := string(rune(0x628))
	mark(b, 1, 1, fields{"note_md": strings.Repeat(two, 1024)})
	mark(b, 1, 1, fields{"note_md": strings.Repeat("a", 2048)})
	id := mark(b, 1, 1, fields{"note_md": "short"})
	for _, note := range []string{strings.Repeat(two, 1024) + "a", strings.Repeat(two, 1025)} {
		b.Refused(422, "note_too_long", "POST", path, fields{"surah": 1, "ayah": 1, "note_md": note})
		b.Refused(422, "note_too_long", "PATCH", path+"/"+id, fields{"note_md": note})
	}
	b.Send(422, "POST", path, fields{"surah": 1, "ayah": 1, "note_md": strings.Repeat("a", 2049)})
	if n := a.Count(`SELECT COUNT(*) FROM bookmarks`); n != 6 {
		t.Errorf("%d bookmarks: something refused was stored", n)
	}
}

func TestBookmarkCategories(t *testing.T) {
	a := startWithText(t)
	b := a.SignUp("amina@b.test", password)
	const path = "/v1/me/bookmark-categories"
	// An accent in one letter and in two is the same name, and other scripts have cases too.
	accent := "\u00c9lan"
	id, _ := category(b, "  Patience "), category(b, accent)
	for _, name := range []string{"Patience", "PATIENCE", " patience", "\u00e9lan", "E\u0301LAN"} {
		b.Refused(409, "bookmark_category_name_taken", "POST", path, fields{"name": name})
	}
	for _, name := range []string{" ", "a\nb", strings.Repeat("a", 61)} {
		b.Refused(422, "validation_failed", "POST", path, fields{"name": name})
		b.Refused(422, "validation_failed", "PATCH", path+"/"+id, fields{"name": name})
	}
	category(b, strings.Repeat(string(rune(0x628)), 60))
	b.Refused(409, "bookmark_category_name_taken", "PATCH", path+"/"+id, fields{"name": strings.ToLower(accent)})
	if got := b.Send(200, "PATCH", path+"/"+id, fields{"name": "PATIENCE"}); got["name"] != "PATIENCE" {
		t.Errorf("%v", got)
	}

	// Somebody else may use the same name.
	yusuf := a.SignUp("yusuf@b.test", password)
	category(yusuf, "Patience")
	yusuf.Send(200, "PATCH", path+"/"+category(yusuf, "Hope"), fields{"name": accent})

	// BM-11: the links go, the bookmarks stay.
	marked := mark(b, 1, 1, fields{"note_md": "n", "category_ids": []string{id}})
	b.Send(204, "DELETE", path+"/"+id, nil)
	got := b.Send(200, "GET", "/v1/me/bookmarks/"+marked, nil)
	if got["note_md"] != "n" || len(got["category_ids"].([]any)) != 0 {
		t.Errorf("%v", got)
	}
	b.Refused(404, "bookmark_category_not_found", "DELETE", path+"/"+id, nil)
	b.Refused(404, "bookmark_category_not_found", "PATCH", path+"/"+id, fields{"name": "New"})
}

func TestFindingBookmarks(t *testing.T) {
	a := startWithText(t)
	b := a.SignUp("amina@b.test", password)
	red, blue := category(b, "red"), category(b, "blue")
	b255red := mark(b, 2, 255, fields{"category_ids": []string{red}})
	b255blue := mark(b, 2, 255, fields{"category_ids": []string{blue}})
	b1red := mark(b, 2, 1, fields{"category_ids": []string{red, blue}})
	b36red := mark(b, 36, 1, fields{"category_ids": []string{red}})
	other := a.SignUp("yusuf@b.test", password)
	mark(other, 2, 255, nil)
	mark(other, 2, 3, nil)

	for query, want := range map[string][]string{
		"":                                   {b36red, b1red, b255blue, b255red},
		"?category=" + red:                   {b36red, b1red, b255red},
		"?surah=2&ayah=255":                  {b255blue, b255red},
		"?surah=2":                           {b1red, b255blue, b255red},
		"?surah=2&ayah=255&category=" + red:  {b255red},
		"?surah=36&ayah=1&category=" + blue:  {},
		"?surah=3&ayah=1":                    {},
		"?category=" + uuid.NewString():      {},
		"?surah=2&ayah=1&category=" + blue:   {b1red},
		"?limit=4":                           {b36red, b1red, b255blue, b255red},
		"?limit=1&surah=2&category=" + red:   {b1red},
		"?surah=2&ayah=286&category=" + blue: {},
	} {
		same(t, query, ids(b.Send(200, "GET", "/v1/me/bookmarks"+query, nil)), want...)
	}
	for _, query := range []string{"?ayah=1", "?surah=115", "?surah=2&ayah=287", "?category=x", "?limit=0", "?limit=101"} {
		b.Refused(422, "validation_failed", "GET", "/v1/me/bookmarks"+query, nil)
	}
	for _, cursor := range []string{"x", "AAAA", strings.Repeat("A", 43)} {
		b.Refused(422, "invalid_cursor", "GET", "/v1/me/bookmarks?cursor="+cursor, nil)
	}

	marks := b.Send(200, "GET", "/v1/me/bookmarks/ayahs?surah=2", nil)
	if fmt.Sprint(marks["items"]) != "[map[ayah:1 count:1] map[ayah:255 count:2]]" {
		t.Errorf("Ayahs with bookmarks: %v", marks)
	}
	if n := len(b.Send(200, "GET", "/v1/me/bookmarks/ayahs?surah=3", nil)["items"].([]any)); n != 0 {
		t.Errorf("%d Ayahs in a Surah without bookmarks", n)
	}
	b.Refused(422, "validation_failed", "GET", "/v1/me/bookmarks/ayahs", nil)
	// An id that nothing has finds nothing, also the one of zeros.
	for _, unknown := range []string{uuid.NewString(), uuid.Nil.String()} {
		if found := b.Send(200, "GET", "/v1/me/bookmarks?category="+unknown, nil)["items"].([]any); len(found) != 0 {
			t.Errorf("category %s: %v", unknown, found)
		}
	}
}

// Every bookmark comes once, also when many were made in the same moment, and while others
// are added and deleted.
func TestPagingThroughBookmarks(t *testing.T) {
	a := startWithText(t)
	b := a.SignUp("amina@b.test", password)
	a.Exec(`INSERT INTO bookmarks (user_id, surah_id, ayah_number, created_at)
		SELECT u.id, 2, n, date_trunc('second', NOW()) - INTERVAL '1 day' + (n / 10) * INTERVAL '1 microsecond'
		FROM users u, generate_series(1, 95) n`)
	seen := map[string]bool{}
	cursor, pages := "", 0
	for {
		page := b.Send(200, "GET", "/v1/me/bookmarks?limit=10"+cursor, nil)
		for _, id := range ids(page) {
			if seen[id] {
				t.Errorf("%s twice", id)
			}
			seen[id] = true
		}
		pages++
		next, more := page["next_cursor"].(string)
		if !more {
			break
		}
		mark(b, 1, 1, nil)
		b.Send(204, "DELETE", "/v1/me/bookmarks/"+ids(page)[9], nil) // the row that the cursor names
		cursor = "&cursor=" + url.QueryEscape(next)
	}
	if len(seen) != 95 || pages != 10 {
		t.Errorf("%d bookmarks on %d pages", len(seen), pages)
	}
}

// BM-1, BM-7: whatever somebody tries with the ids of another person ends like an id that
// does not exist, and changes nothing.
func TestBookmarksOfSomebodyElse(t *testing.T) {
	a := startWithText(t)
	amina, yusuf := a.SignUp("amina@b.test", password), a.SignUp("yusuf@b.test", password)
	secret := category(amina, "Secret")
	id := mark(amina, 2, 255, fields{"note_md": "only for me", "category_ids": []string{secret}})
	mine := mark(yusuf, 1, 1, nil)
	page := amina.Send(200, "GET", "/v1/me/bookmarks?limit=1", nil)
	mark(amina, 1, 2, nil)
	cursor, more := amina.Send(200, "GET", "/v1/me/bookmarks?limit=1", nil)["next_cursor"].(string)
	if !more {
		t.Fatal("no cursor")
	}

	attempts := []struct {
		method, path string // %s is the id
		body         any
		of           string
	}{
		{"GET", "/v1/me/bookmarks/%s", nil, id},
		{"PATCH", "/v1/me/bookmarks/%s", fields{"note_md": "taken"}, id},
		{"PATCH", "/v1/me/bookmarks/%s", fields{"category_ids": []string{}}, id},
		{"PATCH", "/v1/me/bookmarks/%s", fields{}, id},
		{"DELETE", "/v1/me/bookmarks/%s", nil, id},
		{"PATCH", "/v1/me/bookmark-categories/%s", fields{"name": "Taken"}, secret},
		{"DELETE", "/v1/me/bookmark-categories/%s", nil, secret},
		{"GET", "/v1/me/bookmarks?category=%s", nil, secret},
		{"POST", "/v1/me/bookmarks", nil, secret},
		{"PATCH", "/v1/me/bookmarks/" + mine, nil, secret},
	}
	for _, x := range attempts {
		answer := func(id string) string {
			body, path := x.body, x.path
			if strings.Contains(path, "%s") {
				path = fmt.Sprintf(path, id)
			} else if x.method == "POST" {
				body = fields{"surah": 1, "ayah": 1, "category_ids": []string{id}}
			} else {
				body = fields{"category_ids": []string{id}}
			}
			status, out := yusuf.Do(x.method, path, body)
			if status == 201 || status == 200 && x.method != "GET" {
				t.Errorf("%s %s: %d", x.method, path, status)
			}
			return fmt.Sprint(status, out)
		}
		if real, invented := answer(x.of), answer(uuid.NewString()); real != invented {
			t.Errorf("%s %s tells them apart: %s and %s", x.method, x.path, real, invented)
		}
	}
	for path, want := range map[string]string{
		"/v1/me/bookmarks": mine, "/v1/me/bookmark-categories": "", "/v1/me/bookmarks?surah=2&ayah=255": "",
		"/v1/me/bookmarks?cursor=" + cursor: "",
	} {
		if got := strings.Join(ids(yusuf.Send(200, "GET", path, nil)), " "); got != want && got != mine {
			t.Errorf("%s: %s", path, got)
		}
	}
	if marks := yusuf.Send(200, "GET", "/v1/me/bookmarks/ayahs?surah=2", nil); len(marks["items"].([]any)) != 0 {
		t.Errorf("%v", marks)
	}
	now := amina.Send(200, "GET", "/v1/me/bookmarks/"+id, nil)
	if fmt.Sprint(now) != fmt.Sprint(page["items"].([]any)[0]) {
		t.Errorf("it was %v and is %v", page["items"], now)
	}
	// Who is not signed in gets nothing, and there is no address that shares (BM-1).
	a.Browser().Refused(401, "unauthorized", "GET", "/v1/me/bookmarks", nil)
	for _, path := range []string{"/share", "/link", "/visibility"} {
		amina.Send(404, "POST", "/v1/me/bookmarks/"+id+path, fields{})
	}
}

// The database itself refuses to tie the things of two people together.
func TestTheDatabaseKeepsPeopleApart(t *testing.T) {
	a := startWithText(t)
	amina, yusuf := a.SignUp("amina@b.test", password), a.SignUp("yusuf@b.test", password)
	hers, his := mark(amina, 1, 1, nil), category(yusuf, "his")
	for _, owner := range []string{"amina@b.test", "yusuf@b.test"} {
		_, err := a.Pool.Exec(t.Context(), `INSERT INTO bookmark_category_link (bookmark_id, category_id, user_id)
			SELECT $1, $2, id FROM users WHERE email = $3`, hers, his, owner)
		if err == nil {
			t.Errorf("tied together in the name of %s", owner)
		}
	}
	for what, statement := range map[string]string{
		"an Ayah that does not exist": `UPDATE bookmarks SET ayah_number = 8`,
		"a note of 2049 bytes":        `UPDATE bookmarks SET note_md = repeat('a', 2049)`,
		"the same name twice":         `INSERT INTO bookmark_categories (user_id, name) SELECT user_id, 'HIS' FROM bookmark_categories`,
	} {
		if _, err := a.Pool.Exec(t.Context(), statement); err == nil {
			t.Errorf("the database takes %s", what)
		}
	}
	// The statement alone is bound too, not only the service around it, which would undo it.
	stranger := uuid.MustParse(yusuf.Send(200, "GET", "/v1/me", nil)["id"].(string))
	n, err := sqlcdb.New(a.Pool).UpdateBookmark(t.Context(), sqlcdb.UpdateBookmarkParams{ID: uuid.MustParse(hers), UserID: stranger, SetNote: true})
	if err != nil || n != 0 {
		t.Errorf("somebody else changed %d bookmarks, %v", n, err)
	}
}

func TestWhoMaySaveBookmarks(t *testing.T) {
	a := startWithText(t)
	b := a.Browser()
	b.Send(202, "POST", "/v1/auth/signup", apptest.SignUpBody("amina@b.test", password))
	b.SignIn("amina@b.test", password)
	b.Refused(403, "email_not_verified", "POST", "/v1/me/bookmarks", fields{"surah": 1, "ayah": 1})
	b.Refused(403, "email_not_verified", "POST", "/v1/me/bookmark-categories", fields{"name": "x"})
	b.Send(204, "POST", "/v1/auth/verify-email", fields{"token": a.Mail.Token(t, "amina@b.test")})
	id, name := mark(b, 1, 1, nil), category(b, "x")
	a.Exec(`UPDATE users SET is_disabled = TRUE`)
	for path, body := range map[string]fields{
		"POST /v1/me/bookmarks": {"surah": 1, "ayah": 1}, "PATCH /v1/me/bookmarks/" + id: {"note_md": "x"}, "DELETE /v1/me/bookmarks/" + id: nil,
		"POST /v1/me/bookmark-categories": {"name": "y"}, "PATCH /v1/me/bookmark-categories/" + name: {"name": "y"}, "DELETE /v1/me/bookmark-categories/" + name: nil,
	} {
		method, address, _ := strings.Cut(path, " ")
		var send any
		if body != nil {
			send = body
		}
		b.Refused(403, "account_disabled", method, address, send)
	}
}

// Fifty requests at once find room for exactly what is left.
func TestLimitsHoldUnderManyAtOnce(t *testing.T) {
	a := startWithText(t)
	b := a.SignUp("amina@b.test", password)
	a.Exec(`INSERT INTO bookmarks (user_id, surah_id, ayah_number) SELECT id, 1, 1 FROM users, generate_series(1, 9995)`)
	a.Exec(`INSERT INTO bookmark_categories (user_id, name) SELECT id, 'c' || n FROM users, generate_series(1, 195) n`)

	atOnce := func(path, code string, body func(i int) fields) int32 {
		var made atomic.Int32
		var all sync.WaitGroup
		for i := range 50 {
			one := b.Clone() // a Browser is for one at a time
			one.ActAs(b)
			all.Go(func() {
				status, out := one.Do("POST", path, body(i))
				if status == 201 {
					made.Add(1)
				} else if status != 409 || out["code"] != code {
					t.Errorf("%d %v", status, out)
				}
			})
		}
		all.Wait()
		return made.Load()
	}
	if n := atOnce("/v1/me/bookmarks", "too_many_bookmarks", func(int) fields { return fields{"surah": 1, "ayah": 1} }); n != 5 {
		t.Errorf("%d more bookmarks, there was room for 5", n)
	}
	if n := atOnce("/v1/me/bookmark-categories", "too_many_bookmark_categories", func(i int) fields { return fields{"name": fmt.Sprint("n", i)} }); n != 5 {
		t.Errorf("%d more categories, there was room for 5", n)
	}
	a.Exec(`DELETE FROM bookmark_categories`)
	if n := atOnce("/v1/me/bookmark-categories", "bookmark_category_name_taken", func(int) fields { return fields{"name": "same"} }); n != 1 {
		t.Errorf("the same name %d times", n)
	}
}
