//go:build integration

package app_test

import (
	"encoding/json"
	"regexp"
	"strings"
	"sync"
	"testing"

	program "github.com/apudiu/quranprism/api/internal/app"
	"github.com/apudiu/quranprism/api/internal/apptest"
)

const admin = "admin@b.test"

func idOf(t *testing.T, b *apptest.Browser) string {
	t.Helper()
	return b.Send(200, "GET", "/v1/me", nil)["id"].(string)
}

func TestGroups(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(admin, password)
	app.Grant(admin, "Admin", "group:create", "group:view", "group:update", "group:delete", "user:view")
	if me := b.Send(200, "GET", "/v1/me", nil); len(me["permissions"].([]any)) != 5 || me["permissions"].([]any)[0] != "group:create" {
		t.Errorf("permissions: %v", me["permissions"])
	}
	if page := b.Send(200, "GET", "/v1/admin/groups?limit=1", nil); page["total"] != 1.0 || page["limit"] != 1.0 {
		t.Errorf("groups: %v", page)
	}
	b.Send(422, "GET", "/v1/admin/groups?limit=101", nil)
	group := b.Send(201, "POST", "/v1/admin/groups", fields{"name": "Editors"})["id"].(string)
	b.Refused(409, "group_name_taken", "POST", "/v1/admin/groups", fields{"name": "Editors"})
	b.Send(200, "PATCH", "/v1/admin/groups/"+group, fields{"description": "They edit"})
	b.Send(204, "DELETE", "/v1/admin/groups/"+group, nil)
	b.Refused(404, "group_not_found", "GET", "/v1/admin/groups/"+group, nil)
	if users := b.Send(200, "GET", "/v1/admin/users?email=b.test", nil); users["total"] != 1.0 {
		t.Errorf("users: %v", users)
	}
}

func TestMembersOfAGroup(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(admin, password)
	app.SignUp(email, password)
	app.SignUp("nobody@b.test", password)
	app.Grant(admin, "Admin", "group:view", "group:update", "user:view")
	app.Grant(email, "Helpers", "group:view")
	groups := map[string]string{}
	for _, g := range b.Send(200, "GET", "/v1/admin/groups", nil)["items"].([]any) {
		groups[g.(fields)["name"].(string)] = g.(fields)["id"].(string)
	}
	b.Send(204, "POST", "/v1/admin/users/"+idOf(t, b)+"/groups", fields{"group_id": groups["Helpers"]})
	for query, want := range map[string]float64{
		"": 3, "?group_id=" + groups["Admin"]: 1, "?group_id=" + groups["Helpers"]: 2,
		"?email=admin&group_id=" + groups["Helpers"]: 1, "?group_id=00000000-0000-0000-0000-000000000001": 0,
	} {
		if page := b.Send(200, "GET", "/v1/admin/users"+query, nil); page["total"] != want || len(page["items"].([]any)) != int(want) {
			t.Errorf("%q: %v, want %v", query, page, want)
		}
	}
	b.Send(422, "GET", "/v1/admin/users?group_id=x", nil)
}

// ADM-13, PRV-5, PRV-8: names are those of today, and gone with the account.
func TestNamesInTheAuditLog(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(admin, password)
	second := app.SignUp(email, password)
	other := idOf(t, second)
	app.Grant(admin, "Admin", "audit_log:view", "group:create", "group:update", "group:delete", "user:disable")
	app.Grant(email, "Second", "group:update")
	group := b.Send(201, "POST", "/v1/admin/groups", fields{"name": "Editors"})["id"].(string)
	b.Send(204, "POST", "/v1/admin/users/"+other+"/groups", fields{"group_id": group})
	second.Send(200, "PATCH", "/v1/admin/groups/"+group, fields{"name": "Writers"})
	b.Send(204, "POST", "/v1/admin/users/"+other+"/disable", nil)
	app.Exec(`UPDATE users SET name = 'Zahra' WHERE id = $1`, other)

	entry := func(action string) fields {
		t.Helper()
		page := b.Send(200, "GET", "/v1/admin/audit-log?action="+action, nil)
		if len(page["items"].([]any)) != 1 {
			t.Fatalf("%s: %v", action, page)
		}
		return page["items"].([]any)[0].(fields)
	}
	check := func(action string, subject any) fields {
		t.Helper()
		e := entry(action)
		if name, there := e["subject_name"]; !there || name != subject {
			t.Errorf("%s: subject_name is %v (there: %v), want %v", action, name, there, subject)
		}
		return e
	}
	check("group.create", "Writers")
	check("user.disable", "Zahra")
	if e := entry("group.update"); e["actor_name"] != "Zahra" || e["actor_email"] != email {
		t.Errorf("who acted: %v", e)
	}
	if c := check("group_membership.add", "Zahra")["changes"].(fields); c["group_name"] != "Writers" || c["group_id"] != group {
		t.Errorf("changes: %v", c)
	}
	if c := entry("group.create")["changes"].(fields); len(c) != 2 {
		t.Errorf("a group_name without a group_id: %v", c)
	}

	b.Send(204, "DELETE", "/v1/admin/users/"+other+"/groups/"+group, nil)
	if c := check("group_membership.remove", "Zahra")["changes"].(fields); c["group_id"] != group {
		t.Errorf("changes of the removal: %v", c)
	}

	b.Send(204, "DELETE", "/v1/admin/groups/"+group, nil)
	app.Exec(`UPDATE users SET deleted_at = NOW() WHERE id = $1`, other)
	check("group.create", nil)
	check("user.disable", nil)
	if e := entry("group.update"); e["actor_name"] != nil || e["actor_email"] != nil || e["actor_user_id"] != other {
		t.Errorf("who acted, after the account is gone: %v", e)
	}
	if c := check("group_membership.add", nil)["changes"].(fields); len(c) != 2 || c["group_name"] != nil {
		t.Errorf("changes after the group is gone: %v", c)
	}
	if n := app.Count(`SELECT COUNT(*) FROM audit_log WHERE changes::TEXT LIKE '%group_name%' OR changes::TEXT LIKE '%Zahra%'`); n != 0 {
		t.Errorf("%d entries store a name", n)
	}
}

// ACC-7.
func TestDisabledAccount(t *testing.T) {
	app := apptest.Start(t)
	boss, b := app.SignUp(admin, password), app.SignUp(email, password)
	app.Grant(admin, "Admin", "group:update", "group:view", "user:disable")
	app.Grant(email, "Helpers", "group:view")
	id := idOf(t, b)
	laptop := app.Browser()
	laptop.SignIn(email, password)
	b.Send(200, "GET", "/v1/admin/groups", nil)
	b.Refused(403, "insufficient_permissions", "POST", "/v1/admin/users/"+id+"/disable", nil)

	boss.Send(204, "POST", "/v1/admin/users/"+id+"/disable", nil)
	boss.Send(204, "POST", "/v1/admin/users/"+id+"/disable", nil) // changes nothing

	// At once, though the access token is still valid.
	b.Refused(403, "account_disabled", "GET", "/v1/admin/groups", nil)
	b.Refused(403, "account_disabled", "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": "c@d.test"})
	b.Send(401, "POST", "/v1/auth/refresh", nil)
	b.Refused(403, "account_disabled", "POST", "/v1/auth/login", login(password))
	b.Refused(401, "invalid_credentials", "POST", "/v1/auth/login", login("wrong password")) // nobody else is told

	everyWriteIsRefused(t, b)

	boss.Send(204, "POST", "/v1/admin/users/"+id+"/enable", nil)
	laptop.Send(401, "POST", "/v1/auth/refresh", nil) // the sessions of before stay ended
	b.SignIn(email, password)
	b.Send(200, "GET", "/v1/admin/groups", nil)

	boss.Refused(404, "user_not_found", "POST", "/v1/admin/users/00000000-0000-0000-0000-000000000001/disable", nil)
	boss.Refused(409, "last_admin_protected", "POST", "/v1/admin/users/"+idOf(t, boss)+"/disable", nil)
	if n := app.Count(`SELECT COUNT(*) FROM audit_log WHERE action IN ('user.disable', 'user.enable') AND subject_id = $1`, id); n != 2 {
		t.Errorf("%d rows in the audit log, want 2", n)
	}
}

// Every operation that writes and is not public, so also those that are still to come.
func everyWriteIsRefused(t *testing.T, disabled *apptest.Browser) {
	t.Helper()
	var doc struct {
		Paths map[string]map[string]struct {
			Security []any `json:"security"`
		} `json:"paths"`
	}
	raw, err := program.OpenAPI()
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	seen := 0
	for path, methods := range doc.Paths {
		path = regexp.MustCompile(`\{\w+\}`).ReplaceAllString(path, "00000000-0000-0000-0000-000000000001")
		for method, op := range methods {
			if method == "get" || len(op.Security) == 0 {
				continue
			}
			seen++
			disabled.Refused(403, "account_disabled", strings.ToUpper(method), path, fields{})
		}
	}
	if seen < 10 {
		t.Errorf("only %d operations", seen)
	}
}

// ADM-12: the database itself refuses, whoever asks. Only the reference to an account goes
// when its row does.
func TestTheAuditLogIsAppendOnly(t *testing.T) {
	app := apptest.Start(t)
	app.SignUp(email, password)
	app.Exec(`INSERT INTO audit_log (actor_kind, action, subject_type, changes, actor_user_id)
		SELECT 'user', 'group.create', 'group', '{"a": 1}', id FROM users`)
	left := func(where string) int {
		return app.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'group.create' AND ` + where)
	}
	for _, change := range []string{
		`UPDATE audit_log SET action = 'x'`, `UPDATE audit_log SET actor_user_id = NULL, changes = NULL`,
		`UPDATE audit_log SET actor_user_id = NULL, created_at = created_at - INTERVAL '1 microsecond'`,
		`DELETE FROM audit_log`, `TRUNCATE audit_log`, `TRUNCATE users CASCADE`,
	} {
		if _, err := app.Pool.Exec(t.Context(), change); err == nil {
			t.Errorf("%s went through", change)
		}
	}
	if left(`actor_user_id IS NOT NULL AND changes = '{"a": 1}'`) != 1 {
		t.Error("the row is not what it was")
	}

	app.Exec(`DELETE FROM users`)
	if left(`actor_user_id IS NULL AND changes = '{"a": 1}'`) != 1 {
		t.Error("deleting the account did not leave the row without its actor")
	}
	if _, err := app.Pool.Exec(t.Context(), `UPDATE audit_log SET actor_user_id = gen_random_uuid()`); err == nil || !strings.Contains(err.Error(), "append-only") {
		t.Errorf("an actor was put in: %v", err)
	}
}

// ACL-9: an administrator cannot take away what makes them one, by any way.
func TestTheLastAdministratorStays(t *testing.T) {
	app := apptest.Start(t)
	boss := app.SignUp(admin, password)
	app.SignUp(email, password)
	app.Grant(admin, "Admin", "group:update", "group:view", "group:delete", "permission:view", "user:disable")
	app.Grant(email, "Second", "group:update")
	app.Exec(`UPDATE users SET email_verified_at = NULL WHERE email = $1`, email) // does not count
	group := boss.Send(200, "GET", "/v1/admin/groups", nil)["items"].([]any)[0].(fields)["id"].(string)
	var permission string
	for _, p := range boss.Send(200, "GET", "/v1/admin/permissions", nil)["items"].([]any) {
		if p.(fields)["name"] == "group:update" {
			permission = p.(fields)["id"].(string)
		}
	}
	me := idOf(t, boss)
	ways := [][2]string{
		{"DELETE", "/v1/admin/groups/" + group + "/permissions/" + permission}, {"DELETE", "/v1/admin/groups/" + group},
		{"DELETE", "/v1/admin/users/" + me + "/groups/" + group}, {"POST", "/v1/admin/users/" + me + "/disable"},
	}
	for _, way := range ways {
		boss.Refused(409, "last_admin_protected", way[0], way[1], nil)
	}
	app.Exec(`UPDATE users SET email_verified_at = NOW()`)
	boss.Send(204, ways[0][0], ways[0][1], nil)
}

// ACL-9: a disabled administrator does not count as the one who remains.
func TestADisabledAdministratorIsNoneWhoRemains(t *testing.T) {
	app := apptest.Start(t)
	boss, b := app.SignUp(admin, password), app.SignUp(email, password)
	app.Grant(admin, "Admin", "group:update", "group:view", "group:delete", "user:disable")
	app.Grant(email, "Second", "group:update")
	boss.Send(204, "POST", "/v1/admin/users/"+idOf(t, b)+"/disable", nil)
	groups := boss.Send(200, "GET", "/v1/admin/groups", nil)["items"].([]any)
	first := groups[0].(fields)["id"].(string)
	boss.Refused(409, "last_admin_protected", "DELETE", "/v1/admin/groups/"+first, nil)
	boss.Refused(409, "last_admin_protected", "DELETE", "/v1/admin/users/"+idOf(t, boss)+"/groups/"+first, nil)
}

// Two administrators who bar each other at the same moment: one of them stays.
func TestTwoAdministratorsCannotBothGo(t *testing.T) {
	app := apptest.Start(t)
	one, two := app.SignUp(admin, password), app.SignUp(email, password)
	app.Grant(admin, "One", "group:update", "user:disable")
	app.Grant(email, "Two", "group:update", "user:disable")
	first, second := idOf(t, one), idOf(t, two)
	groups := map[string]string{}
	for _, g := range app.Rows(`SELECT name, id::TEXT FROM groups`) {
		groups[g[0]] = g[1]
	}
	for range 20 {
		var wg sync.WaitGroup
		wg.Go(func() { one.Do("DELETE", "/v1/admin/users/"+first+"/groups/"+groups["One"], nil) })
		wg.Go(func() { two.Do("DELETE", "/v1/admin/users/"+second+"/groups/"+groups["Two"], nil) })
		wg.Wait()
		if n := app.Count(`SELECT COUNT(*) FROM group_user`); n != 1 {
			t.Fatalf("%d administrators are left after leaving their groups, want 1", n)
		}
		app.Exec(`INSERT INTO group_user (group_id, user_id) VALUES ($1, $2), ($3, $4) ON CONFLICT DO NOTHING`, groups["One"], first, groups["Two"], second)
	}
	for range 20 {
		var wg sync.WaitGroup
		wg.Go(func() { one.Do("POST", "/v1/admin/users/"+second+"/disable", nil) })
		wg.Go(func() { two.Do("POST", "/v1/admin/users/"+first+"/disable", nil) })
		wg.Wait()
		if n := app.Count(`SELECT COUNT(*) FROM users WHERE NOT is_disabled`); n != 1 {
			t.Fatalf("%d administrators are left, want 1", n)
		}
		app.Exec(`UPDATE users SET is_disabled = FALSE`)
	}
}

// ADM-13, PRV-8.
func TestAuditLog(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(admin, password)
	b.Refused(403, "insufficient_permissions", "GET", "/v1/admin/audit-log", nil)
	other := app.SignUp(email, password)
	app.Grant(email, "Helpers", "group:create", "group:delete")
	other.Refused(403, "insufficient_permissions", "GET", "/v1/admin/audit-log", nil)
	app.Grant(admin, "Admin", "audit_log:view", "group:create", "group:delete")
	group := b.Send(201, "POST", "/v1/admin/groups", fields{"name": "Editors"})["id"].(string)
	b.Send(201, "POST", "/v1/admin/groups", fields{"name": "Readers"})
	b.Send(204, "DELETE", "/v1/admin/groups/"+group, nil)
	app.Exec(`INSERT INTO audit_log (actor_kind, action, subject_type) VALUES ('cli', 'admin.grant', 'user')`)

	list := func(query string) []any {
		t.Helper()
		page := b.Send(200, "GET", "/v1/admin/audit-log"+query, nil)
		return page["items"].([]any)
	}
	all := list("")
	if len(all) != 4 {
		t.Fatalf("%d entries, want 4: %v", len(all), all)
	}
	if e := all[0].(fields); e["actor_kind"] != "cli" || e["actor_name"] != nil || e["actor_user_id"] != nil {
		t.Errorf("the newest entry: %v", e)
	}
	if e := all[1].(fields); e["action"] != "group.delete" || e["actor_name"] != "Amina" || e["actor_email"] != admin ||
		e["changes"].(fields)["name"] != "Editors" {
		t.Errorf("the entry before: %v", e)
	}
	me := idOf(t, b)
	for query, want := range map[string]int{
		"?subject_id=" + group: 2, "?subject_id=" + group + "&action=group.create": 1, "?actor_user_id=" + me: 3,
		"?actor_user_id=" + group: 0, "?subject_type=user": 1, "?limit=2": 2, "?limit=2&offset=3": 1,
	} {
		if got := list(query); len(got) != want {
			t.Errorf("%s: %d entries, want %d", query, len(got), want)
		}
	}
	b.Send(422, "GET", "/v1/admin/audit-log?subject_id=x", nil)

	app.Exec(`UPDATE users SET deleted_at = NOW()`)
	if n := app.Count(`SELECT COUNT(*) FROM audit_log WHERE actor_user_id = $1`, me); n != 3 {
		t.Errorf("%d entries keep the id of who was deleted, want 3", n)
	}
}
