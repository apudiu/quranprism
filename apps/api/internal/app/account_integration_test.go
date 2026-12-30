//go:build integration

package app

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"regexp"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib" // database/sql driver for goose
	"github.com/pressly/goose/v3"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/modules/redis"
	"go.uber.org/fx"

	api "github.com/apudiu/quranprism/api"
	"github.com/apudiu/quranprism/api/internal/platform/cache"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/platform/logger"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
)

type mailbox struct{ last mailer.Mail }

func (m *mailbox) Send(_ context.Context, mail mailer.Mail) error { m.last = mail; return nil }

// browser is one device: it keeps cookies, as a browser does, and an access token.
type browser struct {
	t     *testing.T
	base  string
	http  *http.Client
	token string
}

func newBrowser(t *testing.T, base string) *browser {
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return &browser{t: t, base: base, http: &http.Client{Jar: jar}}
}

func (b *browser) send(want int, method, path string, body any) map[string]any {
	b.t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		b.t.Fatal(err)
	}
	if body == nil {
		raw = nil
	}
	req, err := http.NewRequest(method, b.base+path, bytes.NewReader(raw))
	if err != nil {
		b.t.Fatal(err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if b.token != "" {
		req.Header.Set("Authorization", "Bearer "+b.token)
	}
	res, err := b.http.Do(req)
	if err != nil {
		b.t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	answer, err := io.ReadAll(res.Body)
	if err != nil {
		b.t.Fatal(err)
	}
	if res.StatusCode != want {
		b.t.Fatalf("%s %s: %d %s, want %d", method, path, res.StatusCode, answer, want)
	}
	out := map[string]any{}
	if len(answer) > 0 {
		if err := json.Unmarshal(answer, &out); err != nil {
			b.t.Fatalf("%s %s: %v in %s", method, path, err, answer)
		}
	}
	if token, ok := out["access_token"].(string); ok {
		b.token = token
	}
	return out
}

func (b *browser) cookies() int {
	u, _ := url.Parse(b.base + "/v1/auth/refresh")
	return len(b.http.Jar.Cookies(u))
}

// serve runs the real modules on a real Postgres and Redis.
func serve(t *testing.T) (string, *mailbox, *pgxpool.Pool) {
	t.Helper()
	ctx := t.Context()
	pg, err := postgres.Run(ctx, "postgres:18.7-alpine", postgres.WithDatabase("qp"), postgres.BasicWaitStrategies())
	testcontainers.CleanupContainer(t, pg)
	if err != nil {
		t.Fatal(err)
	}
	rd, err := redis.Run(ctx, "redis:8.12-alpine")
	testcontainers.CleanupContainer(t, rd)
	if err != nil {
		t.Fatal(err)
	}
	dsn, err := pg.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	redisURL, err := rd.ConnectionString(ctx)
	if err != nil {
		t.Fatal(err)
	}

	conn, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	goose.SetBaseFS(api.MigrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}
	if err := goose.Up(conn, "migrations"); err != nil {
		t.Fatal(err)
	}

	for k, v := range map[string]string{
		"DATABASE_URL": dsn, "REDIS_URL": redisURL, "NATS_URL": "nats://unused",
		"JWT_SECRETS": "a-secret-for-tests-only-0123456789", "MAILER_FROM": "a@b.test",
	} {
		t.Setenv(k, v)
	}
	box := &mailbox{}
	var handler *chi.Mux
	var pool *pgxpool.Pool
	a := fx.New(fx.NopLogger, config.Module, logger.Module, db.Module, cache.Module, jwt.Module,
		fx.Provide(func() mailer.Mailer { return box }), Domains, fx.Provide(NewRouter), fx.Populate(&handler, &pool))
	if err := a.Start(ctx); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = a.Stop(context.WithoutCancel(ctx)) })
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	return srv.URL, box, pool
}

func TestAccountFromSignUpToSignOut(t *testing.T) {
	base, box, pool := serve(t)
	token := func() string {
		t.Helper()
		m := regexp.MustCompile(`token=(\S+)`).FindStringSubmatch(box.last.Text)
		if m == nil {
			t.Fatalf("no link in %q", box.last.Text)
		}
		return m[1]
	}
	type fields = map[string]any
	const first, second, third = "the first password", "the second password", "the third password"

	phone, laptop := newBrowser(t, base), newBrowser(t, base)

	if p := phone.send(422, "POST", "/v1/auth/signup", fields{"email": "a@b.test", "password": "short", "name": "A", "tos_accepted": true}); p["code"] != "validation_failed" {
		t.Errorf("a short password: %v", p)
	}
	phone.send(202, "POST", "/v1/auth/signup", fields{"email": "a@b.test", "password": first, "name": "Amina", "tos_accepted": true})
	login := fields{"email": "a@b.test", "password": first}
	if p := phone.send(403, "POST", "/v1/auth/login", login); p["code"] != "email_not_verified" {
		t.Errorf("before the address is confirmed: %v", p)
	}
	phone.send(204, "POST", "/v1/auth/verify-email", fields{"token": token()})
	phone.send(400, "POST", "/v1/auth/verify-email", fields{"token": token()}) // works once

	phone.send(200, "POST", "/v1/auth/login", login)
	laptop.send(200, "POST", "/v1/auth/login", login)
	if me := phone.send(200, "GET", "/v1/me", nil); me["email"] != "a@b.test" || me["groups"] == nil {
		t.Errorf("me: %v", me)
	}
	if me := phone.send(200, "PATCH", "/v1/me", fields{"name": "Amina K."}); me["name"] != "Amina K." {
		t.Errorf("renamed: %v", me)
	}
	if p := phone.send(403, "GET", "/v1/admin/groups", nil); p["code"] != "insufficient_permissions" {
		t.Errorf("without a permission: %v", p)
	}

	// The device that changes the password stays signed in, every other one does not.
	phone.send(204, "POST", "/v1/auth/change-password", fields{"current_password": first, "new_password": second})
	phone.send(200, "POST", "/v1/auth/refresh", nil)
	laptop.send(401, "POST", "/v1/auth/refresh", nil)
	if n := laptop.cookies(); n != 0 {
		t.Errorf("a refused session leaves %d cookies", n)
	}

	phone.send(202, "POST", "/v1/auth/forgot-password", fields{"email": "a@b.test"})
	phone.send(204, "POST", "/v1/auth/reset-password", fields{"token": token(), "new_password": third})
	phone.send(401, "POST", "/v1/auth/refresh", nil)
	phone.send(200, "POST", "/v1/auth/login", fields{"email": "a@b.test", "password": third})

	// With the permissions, the admin operations work.
	if _, err := pool.Exec(t.Context(), `WITH g AS (INSERT INTO groups (name) VALUES ('Admin') RETURNING id),
		p AS (INSERT INTO group_permission (group_id, permission_id) SELECT g.id, permissions.id FROM g, permissions)
		INSERT INTO group_user (group_id, user_id) SELECT g.id, users.id FROM g, users`); err != nil {
		t.Fatal(err)
	}
	if page := phone.send(200, "GET", "/v1/admin/groups?limit=1", nil); page["total"] != 1.0 || page["limit"] != 1.0 {
		t.Errorf("groups: %v", page)
	}
	phone.send(422, "GET", "/v1/admin/groups?limit=101", nil)
	group := phone.send(201, "POST", "/v1/admin/groups", fields{"name": "Editors"})
	phone.send(409, "POST", "/v1/admin/groups", fields{"name": "Editors"})
	phone.send(200, "PATCH", "/v1/admin/groups/"+group["id"].(string), fields{"description": "They edit"})
	phone.send(204, "DELETE", "/v1/admin/groups/"+group["id"].(string), nil)
	phone.send(404, "GET", "/v1/admin/groups/"+group["id"].(string), nil)
	if users := phone.send(200, "GET", "/v1/admin/users?email=b.test", nil); users["total"] != 1.0 {
		t.Errorf("users: %v", users)
	}

	phone.send(204, "POST", "/v1/auth/logout", nil)
	if n := phone.cookies(); n != 0 {
		t.Errorf("signing out leaves %d cookies", n)
	}
}

// A database that is away must not sign anybody out.
func TestRefreshKeepsTheCookieWhenTheDatabaseIsAway(t *testing.T) {
	base, box, pool := serve(t)
	b := newBrowser(t, base)
	b.send(202, "POST", "/v1/auth/signup", map[string]any{"email": "a@b.test", "password": "a long password", "name": "A", "tos_accepted": true})
	b.send(204, "POST", "/v1/auth/verify-email", map[string]any{"token": regexp.MustCompile(`token=(\S+)`).FindStringSubmatch(box.last.Text)[1]})
	b.send(200, "POST", "/v1/auth/login", map[string]any{"email": "a@b.test", "password": "a long password"})
	pool.Close()
	b.send(500, "POST", "/v1/auth/refresh", nil)
	if b.cookies() != 1 {
		t.Error("the cookie is gone")
	}
}
