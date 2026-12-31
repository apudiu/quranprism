//go:build integration

package main

import (
	"bytes"
	"context"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/storage/storagetest"
)

func qp(t *testing.T, all []command, args ...string) (string, error) {
	t.Helper()
	var out bytes.Buffer
	root := newRoot(all)
	root.SilenceUsage = true
	root.SetArgs(args)
	root.SetOut(&out)
	root.SetErr(&out)
	err := root.ExecuteContext(t.Context())
	return out.String(), err
}

// everything is a fingerprint of all rows of the tables that a command could write to.
const everything = `SELECT md5(string_agg(t, '' ORDER BY t)) FROM (SELECT x::TEXT AS t FROM sources x UNION ALL SELECT x::TEXT FROM permissions x
	UNION ALL SELECT x::TEXT FROM groups x UNION ALL SELECT x::TEXT FROM surahs x UNION ALL SELECT x::TEXT FROM audit_log x
	UNION ALL SELECT x::TEXT FROM goose_db_version x UNION ALL SELECT x::TEXT FROM river_job x UNION ALL SELECT x::TEXT FROM installation x) y`

func TestNoCommandWritesToTheOtherMode(t *testing.T) {
	storagetest.Env(t)
	a := apptest.Start(t)
	a.StopWorker()
	a.SignUp("amina@b.test", "a password of mine")
	a.Exec(`INSERT INTO sources (slug, name, kind, url, state, reason, decided_at) VALUES ('example-press', 'Example Press', 'publisher', 'https://example.org', 'withdrawn', 'r', NOW())`)
	a.Exec(`UPDATE permissions SET description = 'not touched'`)
	before := a.Rows(everything)[0][0]
	args := map[string][]string{
		"source:purge": {"--source=example-press", "--confirm=example-press"}, "admin:grant": {"--email=amina@b.test"},
		"user:export": {"--id=" + uuid.NewString(), "--reason=r", "--out=-"}, "user:erase": {"--id=" + uuid.NewString(), "--reason=r"},
	}
	t.Setenv("CATALOG_MODE", "demo")
	for _, c := range commands() {
		if c.mode != sameMode && c.mode != sameModeOrNew {
			continue
		}
		if _, err := qp(t, commands(), append([]string{c.Name()}, args[c.Name()]...)...); err == nil || !strings.Contains(err.Error(), `"public" installation`) {
			t.Errorf("%s runs on a database of the other mode: %v", c.Name(), err)
		}
		if a.Rows(everything)[0][0] != before {
			t.Fatalf("%s changed something", c.Name())
		}
	}
	t.Setenv("CATALOG_MODE", "public")
	for _, name := range []string{"seed:run", "content:ingest", "admin:grant"} {
		if _, err := qp(t, commands(), append([]string{name}, args[name]...)...); err != nil {
			t.Errorf("%s in its own mode: %v", name, err)
		}
	}
}

// An empty database of its own, beside that of the other tests.
func TestMigratingLooksAtTheModeFirst(t *testing.T) {
	a := apptest.Start(t)
	a.Exec(`DROP DATABASE IF EXISTS qp_new`)
	a.Exec(`CREATE DATABASE qp_new`)
	at, err := url.Parse(os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	at.Path = "/qp_new"
	t.Setenv("DATABASE_URL", at.String())
	pool, err := pgxpool.New(t.Context(), at.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	ask := func(query string) (out string) {
		t.Helper()
		if err := pool.QueryRow(t.Context(), query).Scan(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	const tables = `SELECT COUNT(*)::TEXT FROM pg_tables WHERE schemaname = 'public'`

	t.Setenv("CATALOG_MODE", "Demo")
	if _, err := qp(t, commands(), "migrate:up"); err == nil || ask(tables) != "0" {
		t.Errorf("a mode that there is not made %s tables: %v", ask(tables), err)
	}
	t.Setenv("CATALOG_MODE", "demo")
	if _, err := qp(t, commands(), "seed:run"); err == nil {
		t.Error("seed:run takes a database that does not say what it is for")
	}
	if _, err := qp(t, commands(), "migrate:up"); err != nil || ask(`SELECT mode FROM installation`) != "demo" {
		t.Fatalf("a new database: %v", err)
	}
	// One migration is missing, and must not come from a program of the other mode.
	if _, err := pool.Exec(t.Context(), `DELETE FROM goose_db_version WHERE version_id = (SELECT MAX(version_id) FROM goose_db_version)`); err != nil {
		t.Fatal(err)
	}
	versions := ask(`SELECT COUNT(*)::TEXT FROM goose_db_version`)
	t.Setenv("CATALOG_MODE", "public")
	if _, err := qp(t, commands(), "migrate:up"); err == nil || !strings.Contains(err.Error(), `"demo" installation`) || ask(`SELECT COUNT(*)::TEXT FROM goose_db_version`) != versions {
		t.Errorf("the other mode migrates: %v", err)
	}
}

type spy struct{ told *int }

func (s spy) Check(context.Context, db.Tx) error {
	*s.told++
	return nil
}

func TestPurgingFromTheCommandLine(t *testing.T) {
	storagetest.Env(t)
	a := apptest.Start(t)
	a.StopWorker()
	a.Exec(`INSERT INTO sources (slug, name, kind, url, state, reason, decided_at) VALUES ('example-press', 'Example Press', 'publisher', 'https://example.org', 'withdrawn', 'They declined.', NOW())`)
	told := 0
	// Whoever the module tells is told here too: the command has no wiring of its own.
	purge := func(args ...string) (string, error) {
		return qp(t, []command{{newSourcePurgeCmd(fx.Decorate(func() catalog.Withdrawals { return spy{&told} })), sameMode}}, append([]string{"source:purge", "--source=example-press"}, args...)...)
	}
	asked := func() int { return a.Count(`SELECT COUNT(*) FROM sources WHERE purge_asked_at IS NOT NULL`) }
	if out, err := purge(); err != nil || asked() != 0 || told != 0 || !strings.Contains(out, "nothing was done") {
		t.Errorf("without --confirm: %v, asked for %d, told %d: %s", err, asked(), told, out)
	}
	if _, err := purge("--confirm=example"); err == nil || asked() != 0 {
		t.Errorf("with another slug: %v", err)
	}
	if _, err := purge("--confirm=example-press"); err != nil || asked() != 1 || told != 1 {
		t.Errorf("confirmed: %v, asked for %d, told %d", err, asked(), told)
	}
	if out, err := purge(); err != nil || !strings.Contains(out, "is not finished") {
		t.Errorf("before a worker ran: %v: %s", err, out)
	}
	a.Exec(`UPDATE sources SET purged_at = NOW()`)
	if out, err := purge("--confirm=example-press"); err != nil || !strings.Contains(out, "was purged") || told != 1 {
		t.Errorf("finished: %v: %s", err, out)
	}
}
