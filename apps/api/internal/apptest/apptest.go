//go:build integration

// Package apptest runs the real modules on a real Postgres and Redis for integration
// tests. A test package shares its two containers; every Start begins with empty tables.
package apptest

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"regexp"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib" // database/sql driver for goose
	"github.com/pressly/goose/v3"
	goredis "github.com/redis/go-redis/v9"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
	"github.com/riverqueue/river/rivertype"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/modules/redis"
	"go.uber.org/fx"

	api "github.com/apudiu/quranprism/api"
	"github.com/apudiu/quranprism/api/internal/app"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/platform/cache"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/platform/logger"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// Fields is a JSON object.
type Fields = map[string]any

// TermsVersion is what a sign-up has to name.
const TermsVersion = "2026-12-31"

// App is the API as it runs.
type App struct {
	t    *testing.T
	URL  string
	Pool *pgxpool.Pool
	Mail *Mailbox
	// Files is the store with the keys of the API, JobFiles with those of the worker. They
	// reach one only in a test that calls storagetest.Env before Start.
	Files, JobFiles *storage.Store

	jobs   []queue.Jobs
	worker *queue.Client
}

// containers live as long as the test program; testcontainers removes them after it.
var containers = sync.OnceValues(func() (urls [2]string, err error) {
	ctx := context.Background()
	pg, err := postgres.Run(ctx, "postgres:18.7-alpine", postgres.WithDatabase("qp"), postgres.BasicWaitStrategies())
	if err != nil {
		return urls, err
	}
	rd, err := redis.Run(ctx, "redis:8.12-alpine")
	if err != nil {
		return urls, err
	}
	if urls[0], err = pg.ConnectionString(ctx, "sslmode=disable"); err != nil {
		return urls, err
	}
	if urls[1], err = rd.ConnectionString(ctx); err != nil {
		return urls, err
	}
	conn, err := sql.Open("pgx", urls[0])
	if err != nil {
		return urls, err
	}
	defer func() { _ = conn.Close() }()
	goose.SetBaseFS(api.MigrationsFS)
	goose.SetLogger(goose.NopLogger())
	if err := goose.SetDialect("postgres"); err != nil {
		return urls, err
	}
	if err := goose.Up(conn, "migrations"); err != nil {
		return urls, err
	}
	pool, err := pgxpool.New(ctx, urls[0])
	if err != nil {
		return urls, err
	}
	defer pool.Close()
	m, err := rivermigrate.New(riverpgxv5.New(pool), nil)
	if err != nil {
		return urls, err
	}
	if _, err = m.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		return urls, err
	}
	return urls, catalog.Install(ctx, sqlcdb.New(pool), config.CatalogConfig{Mode: config.CatalogPublic})
})

// platform is what every program here stands on. Mails go into the box, and no NATS is there.
func (a *App) platform() fx.Option {
	return fx.Options(fx.NopLogger, config.Module, logger.Module, db.Module, cache.Module, jwt.Module, queue.Module, media.Module,
		fx.Provide(func() mailer.Mailer { return a.Mail }))
}

type jobsIn struct {
	fx.In
	Jobs []queue.Jobs `group:"jobs"`
}

// empty also empties the audit log, which refuses that as long as its triggers are on.
func (a *App) empty() {
	a.t.Helper()
	err := pgx.BeginFunc(a.t.Context(), a.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(a.t.Context(), `SET LOCAL session_replication_role = replica`); err != nil {
			return err
		}
		for _, sql := range []string{
			`TRUNCATE users, groups, login_attempts, audit_log, river_job, erasures, sources, translators, offer_listeners CASCADE`,
			`DELETE FROM languages WHERE tag <> ALL ('{ar, en, fr, zh-Hans, fa, bn}')`, // what the migration put in stays
			`UPDATE languages SET is_disabled = FALSE`,
		} {
			if _, err := tx.Exec(a.t.Context(), sql); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		a.t.Fatal(err)
	}
}

// running is the App whose worker was started last. All of them share one database.
var running *App

// StartWorker does the jobs of all modules, as serve:worker does. Start calls it.
func (a *App) StartWorker() {
	a.t.Helper()
	workers := river.NewWorkers()
	for _, j := range a.jobs {
		j.Register(workers)
	}
	var err error
	a.worker, err = river.NewClient(riverpgxv5.New(a.Pool), &river.Config{
		Queues: map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: 4}}, Workers: workers,
		RetryPolicy: soon{}, Middleware: queue.Discreet(), TestOnly: true, Logger: slog.New(slog.DiscardHandler),
	})
	if err != nil {
		a.t.Fatal(err)
	}
	if err := a.worker.Start(context.WithoutCancel(a.t.Context())); err != nil {
		a.t.Fatal(err)
	}
}

// StopWorker leaves jobs lying until StartWorker.
func (a *App) StopWorker() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = a.worker.StopAndCancel(ctx)
}

// soon tries a failed job again without a wait.
type soon struct{}

func (soon) NextRetry(*rivertype.JobRow) time.Time { return time.Now() }

// Start runs the API until the test ends. Tests that call it cannot run in parallel. The
// options come on top of what the API and the worker are made of, for doubles.
func Start(t *testing.T, options ...fx.Option) *App {
	t.Helper()
	urls, err := containers()
	if err != nil {
		t.Fatal(err)
	}
	for k, v := range map[string]string{
		"DATABASE_URL": urls[0], "REDIS_URL": urls[1], "NATS_URL": "nats://unused",
		"JWT_SECRETS": "a-secret-for-tests-only-0123456789", "MAILER_FROM": "a@b.test",
	} {
		t.Setenv(k, v)
	}
	if os.Getenv("S3_ENDPOINT") == "" { // nobody listens on port 1
		for k, v := range map[string]string{
			"S3_ENDPOINT": "http://127.0.0.1:1", "S3_PRIVATE_BUCKET": "private", "S3_PUBLIC_BUCKET": "public", "S3_PUBLIC_URL": "http://127.0.0.1:1/public",
			"S3_ACCESS_KEY": "api", "S3_SECRET_KEY": "api", "S3_WORKER_ACCESS_KEY": "worker", "S3_WORKER_SECRET_KEY": "worker",
		} {
			t.Setenv(k, v)
		}
	}
	a := &App{t: t, Mail: &Mailbox{}}
	var handler *chi.Mux
	var rdb *goredis.Client
	program := fx.New(a.platform(), app.API, fx.Options(options...), fx.Populate(&handler, &a.Pool, &rdb, &a.Files))
	if err := program.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = program.Stop(context.Background()) })
	// A program of its own, as in reality: what the API may not do fails in the API here too.
	worker := fx.New(a.platform(), app.Jobs, fx.Options(options...), fx.Populate(&a.JobFiles), fx.Invoke(func(in jobsIn) { a.jobs = in.Jobs }))
	if err := worker.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = worker.Stop(context.Background()) })
	if err := rdb.FlushAll(t.Context()).Err(); err != nil {
		t.Fatal(err)
	}
	a.empty()
	if running != nil {
		running.StopWorker() // of an App earlier in the same test: it would take the jobs of this one
	}
	running = a
	a.StartWorker()
	t.Cleanup(a.StopWorker)
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	a.URL = srv.URL
	return a
}

// Process starts another program on the same database, such as a worker, until the test
// ends or stop is called. The worker of Start stops first, or it would take the jobs of this one.
func (a *App) Process(options ...fx.Option) (stop func()) {
	a.t.Helper()
	if a.worker != nil {
		a.StopWorker()
		// Cut off, it does not give up being the leader, and the next one would wait 15 seconds.
		a.Exec(`DELETE FROM river_leader`)
	}
	program := fx.New(append(options, a.platform(), app.Jobs)...)
	if err := program.Start(a.t.Context()); err != nil {
		a.t.Fatal(err)
	}
	stop = sync.OnceFunc(func() {
		if err := program.Stop(context.Background()); err != nil {
			a.t.Error(err)
		}
	})
	a.t.Cleanup(stop)
	return stop
}

// Starts tries whether the API starts on this database with the environment as it is now.
func (a *App) Starts() error {
	program := fx.New(a.platform(), app.API, fx.Invoke(func(*chi.Mux) {}))
	return errors.Join(program.Start(a.t.Context()), program.Stop(context.WithoutCancel(a.t.Context())))
}

// Exec changes the database behind the back of the API.
func (a *App) Exec(query string, args ...any) {
	a.t.Helper()
	if _, err := a.Pool.Exec(a.t.Context(), query, args...); err != nil {
		a.t.Fatal(err)
	}
}

// Count is the number that a query answers with.
func (a *App) Count(query string, args ...any) int {
	a.t.Helper()
	var n int
	if err := a.Pool.QueryRow(a.t.Context(), query, args...).Scan(&n); err != nil {
		a.t.Fatal(err)
	}
	return n
}

// Rows is what a query answers with, all of it text.
func (a *App) Rows(query string) [][]string {
	a.t.Helper()
	rows, err := a.Pool.Query(a.t.Context(), query)
	if err != nil {
		a.t.Fatal(err)
	}
	out, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) ([]string, error) {
		line := make([]string, len(row.FieldDescriptions()))
		to := make([]any, len(line))
		for i := range line {
			to[i] = &line[i]
		}
		return line, row.Scan(to...)
	})
	if err != nil {
		a.t.Fatal(err)
	}
	return out
}

// SignUp makes an account whose address is confirmed, and signs in with it.
func (a *App) SignUp(email, password string) *Browser {
	a.t.Helper()
	b := a.Browser()
	b.Send(202, "POST", "/v1/auth/signup", SignUpBody(email, password))
	b.Send(204, "POST", "/v1/auth/verify-email", Fields{"token": a.Mail.Token(a.t, email)})
	b.SignIn(email, password)
	return b
}

// SignUpBody is a sign-up that is accepted.
func SignUpBody(email, password string) Fields {
	return Fields{"email": email, "password": password, "name": "Amina", "tos_accepted": true, "terms_version": TermsVersion}
}

// Grant gives permissions to somebody, through a group of the given name.
func (a *App) Grant(email, group string, permissions ...string) {
	a.t.Helper()
	a.Exec(`WITH g AS (INSERT INTO groups (name) VALUES ($2) RETURNING id),
		p AS (INSERT INTO group_permission (group_id, permission_id) SELECT g.id, permissions.id FROM g, permissions WHERE name = ANY($3))
		INSERT INTO group_user (group_id, user_id) SELECT g.id, users.id FROM g, users WHERE email = $1`, email, group, permissions)
}

// Browser is one device: it keeps cookies, as a browser does, and an access token.
type Browser struct {
	t     *testing.T
	base  string
	http  *http.Client
	token string

	Header http.Header // of the last answer
}

// Browser is a new device that nobody is signed in on.
func (a *App) Browser() *Browser {
	jar, err := cookiejar.New(nil)
	if err != nil {
		a.t.Fatal(err)
	}
	return &Browser{t: a.t, base: a.URL, http: &http.Client{Jar: jar}}
}

// SignIn has to work.
func (b *Browser) SignIn(email, password string) {
	b.t.Helper()
	b.Send(200, "POST", "/v1/auth/login", Fields{"email": email, "password": password})
}

// Send fails the test unless the answer has the status want.
func (b *Browser) Send(want int, method, path string, body any) Fields {
	b.t.Helper()
	status, out := b.Do(method, path, body)
	if status != want {
		b.t.Fatalf("%s %s: %d %v, want %d", method, path, status, out, want)
	}
	return out
}

// Refused is Send for an answer with a problem of this code.
func (b *Browser) Refused(want int, code, method, path string, body any) {
	b.t.Helper()
	if p := b.Send(want, method, path, body); p["code"] != code {
		b.t.Errorf("%s %s: %v, want the code %q", method, path, p, code)
	}
}

// Do sends a request and takes the access token from the answer, if there is one.
func (b *Browser) Do(method, path string, body any) (int, Fields) {
	b.t.Helper()
	var raw []byte
	if body != nil {
		var err error
		if raw, err = json.Marshal(body); err != nil {
			b.t.Fatal(err)
		}
	}
	contentType := ""
	if body != nil {
		contentType = "application/json"
	}
	return b.send(method, path, contentType, raw)
}

// Upload sends a file as it is, and fails the test unless the answer has the status want.
func (b *Browser) Upload(want int, path string, file []byte) Fields {
	b.t.Helper()
	status, out := b.DoUpload(path, file)
	if status != want {
		b.t.Fatalf("upload to %s: %d %v, want %d", path, status, out, want)
	}
	return out
}

// DoUpload sends a file and leaves the answer to the test.
func (b *Browser) DoUpload(path string, file []byte) (int, Fields) {
	b.t.Helper()
	return b.send("POST", path, "application/octet-stream", file)
}

func (b *Browser) send(method, path, contentType string, raw []byte) (int, Fields) {
	b.t.Helper()
	req, err := http.NewRequestWithContext(b.t.Context(), method, b.base+path, bytes.NewReader(raw))
	if err != nil {
		b.t.Fatal(err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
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
	out := Fields{}
	if len(answer) > 0 {
		if err := json.Unmarshal(answer, &out); err != nil {
			b.t.Fatalf("%s %s: %v in %s", method, path, err, answer)
		}
	}
	if token, ok := out["access_token"].(string); ok {
		b.token = token
	}
	b.Header = res.Header
	return res.StatusCode, out
}

func (b *Browser) authURL() *url.URL {
	u, err := url.Parse(b.base + "/v1/auth/refresh")
	if err != nil {
		b.t.Fatal(err)
	}
	return u
}

// Cookies are what the browser would send to refresh the session.
func (b *Browser) Cookies() []*http.Cookie { return b.http.Jar.Cookies(b.authURL()) }

// Clone is a second device with the same cookies: a thief, or a request sent twice.
func (b *Browser) Clone() *Browser {
	jar, err := cookiejar.New(nil)
	if err != nil {
		b.t.Fatal(err)
	}
	cookies := b.Cookies()
	for _, c := range cookies {
		c.Path = "/v1/auth"
	}
	jar.SetCookies(b.authURL(), cookies)
	return &Browser{t: b.t, base: b.base, http: &http.Client{Jar: jar}}
}

// Fatal ends the test, for helpers that have only the Browser.
func (b *Browser) Fatal(args ...any) {
	b.t.Helper()
	b.t.Fatal(args...)
}

// ActAs takes the access token of another browser and keeps the cookies.
func (b *Browser) ActAs(other *Browser) { b.token = other.token }

// Mailbox takes every mail instead of a server. Mails go out after the answer, so
// reading waits for them.
type Mailbox struct {
	mu    sync.Mutex
	mails []mailer.Mail
	Fails error // what sending answers, when it is set before the first request
}

// Send satisfies mailer.Mailer.
func (m *Mailbox) Send(_ context.Context, mail mailer.Mail) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.Fails != nil {
		return m.Fails
	}
	m.mails = append(m.mails, mail)
	return nil
}

func (m *Mailbox) take(to string) (mailer.Mail, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	i := slices.IndexFunc(m.mails, func(x mailer.Mail) bool { return x.To == to })
	if i < 0 {
		return mailer.Mail{}, false
	}
	mail := m.mails[i]
	m.mails = slices.Delete(m.mails, i, i+1)
	return mail, true
}

// Any takes the oldest unread mail to an address, if there is one.
func (m *Mailbox) Any(to string) (mailer.Mail, bool) { return m.take(to) }

// Refuse makes every sending from now on fail, until it is called with nil.
func (m *Mailbox) Refuse(err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.Fails = err
}

// Next takes the oldest unread mail to an address out of the box.
func (m *Mailbox) Next(t *testing.T, to string) mailer.Mail {
	t.Helper()
	for range 500 {
		if mail, ok := m.take(to); ok {
			return mail
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("no mail to %s", to)
	return mailer.Mail{}
}

// None fails when an address got a mail. It waits long enough for one to arrive.
func (m *Mailbox) None(t *testing.T, to string) {
	t.Helper()
	time.Sleep(200 * time.Millisecond)
	if mail, ok := m.take(to); ok {
		t.Errorf("a mail to %s: %q", to, mail.Subject)
	}
}

var link = regexp.MustCompile(`token=([0-9a-f]+)`)

// Token is what the link in the next mail carries.
func (m *Mailbox) Token(t *testing.T, to string) string {
	t.Helper()
	mail := m.Next(t, to)
	found := link.FindStringSubmatch(mail.Text)
	if found == nil {
		t.Fatalf("no link in %q", mail.Text)
	}
	return found[1]
}
