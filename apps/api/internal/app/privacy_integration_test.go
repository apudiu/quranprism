//go:build integration

package app_test

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	goredis "github.com/redis/go-redis/v9"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/notify"
	"github.com/apudiu/quranprism/api/internal/modules/privacy"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/platform/storage/storagetest"
)

const (
	dataExport = "/v1/me/data-export"
	deletion   = "/v1/me/deletion"
	aDay       = 24 * time.Hour
)

// home is an App with a store, a clock that is set, and a look at each step of the jobs.
type home struct {
	*apptest.App
	t     *testing.T
	rdb   *goredis.Client
	svc   *notify.Service
	ahead atomic.Int64                 // how far the clocks of the privacy module are
	wrong atomic.Int64                 // how wrong the one of this machine is beside that of the database
	step  atomic.Pointer[func(string)] // what happens at each step
}

func (p *home) later(d time.Duration) { p.ahead.Add(int64(d)) }

func (p *home) at(fn func(step string)) { p.step.Store(&fn) }

func startPlace(t *testing.T, options ...fx.Option) *home {
	t.Helper()
	storagetest.Env(t)
	return startAt(t, os.Getenv("S3_ENDPOINT"), options...)
}

func startAt(t *testing.T, store string, options ...fx.Option) *home {
	t.Helper()
	t.Setenv("S3_ENDPOINT", store)
	p := &home{t: t}
	p.at(func(string) {})
	p.App = startWithText(t, append(options, fx.Populate(&p.rdb, &p.svc),
		fx.Decorate(func(privacy.Clock) privacy.Clock {
			return privacy.Clock{
				Machine: func() time.Time { return time.Now().Add(time.Duration(p.wrong.Load())) },
				Ahead:   func() time.Duration { return time.Duration(p.ahead.Load()) },
			}
		}),
		fx.Provide(func() privacy.Probe { return func(step string) { (*p.step.Load())(step) } }))...)
	return p
}

// As on a machine far from UTC, so that a test notices a time in another zone.
func init() { time.Local = time.FixedZone("somewhere", 6*60*60) }

// kind is a job without arguments.
type kind struct{ name string }

func (k kind) Kind() string { return k.name }

// do runs one of the jobs of each day, and answers with the state that it ended in.
func (p *home) do(name string) string {
	p.t.Helper()
	c, err := river.NewClient(riverpgxv5.New(p.Pool), &river.Config{})
	if err != nil {
		p.t.Fatal(err)
	}
	job, err := c.Insert(p.t.Context(), kind{name}, &river.InsertOpts{MaxAttempts: 2})
	if err != nil {
		p.t.Fatal(err)
	}
	var state string
	eventually(p.t, name, func() bool {
		if err := p.Pool.QueryRow(p.t.Context(), `SELECT COALESCE((SELECT state::TEXT FROM river_job WHERE id = $1), 'gone')`, job.Job.ID).Scan(&state); err != nil {
			p.t.Fatal(err)
		}
		return state == "completed" || state == "discarded"
	})
	if state == "discarded" {
		p.t.Logf("%s: %v", name, p.Rows(`SELECT array_to_string(errors, E'\n') FROM river_job WHERE id = `+strconv.FormatInt(job.Job.ID, 10)))
	}
	return state
}

func (p *home) erasuresDone() {
	p.t.Helper()
	defer func() {
		if p.t.Failed() {
			p.t.Logf("jobs: %v", p.Rows(`SELECT kind || ' ' || state::TEXT || ' ' || attempt || ' ' || COALESCE(array_to_string(errors, ' '), '') FROM river_job`))
		}
	}()
	eventually(p.t, "every erasure is finished", func() bool { return p.Count(`SELECT COUNT(*) FROM erasures`) == 0 })
}

// copies are the keys of all archives of the store that belong to a request of this database.
// Other tests of the package leave theirs.
func (p *home) copies(export string) []string {
	p.t.Helper()
	var keys []string
	for o, err := range p.JobFiles.List(p.t.Context(), storage.Private, "exports/"+export) {
		if err != nil {
			p.t.Fatal(err)
		}
		keys = append(keys, o.Key)
	}
	return keys
}

// copyOf asks for a copy and waits until it is ready.
func (p *home) copyOf(b *apptest.Browser) fields {
	p.t.Helper()
	b.Send(202, "POST", dataExport, nil)
	return p.ready(b)
}

func (p *home) ready(b *apptest.Browser) (out fields) {
	p.t.Helper()
	eventually(p.t, "the copy is ready", func() bool {
		out = b.Send(200, "GET", dataExport, nil)
		return out["state"] == "ready"
	})
	return out
}

// unpack gets the archive as a browser would: with nothing but the address.
func unpack(t *testing.T, b *apptest.Browser) (files map[string]string, link string) {
	t.Helper()
	link = b.Send(200, "POST", dataExport+"/link", nil)["url"].(string)
	res, raw := visit(t, "GET", link, "", "")
	if res.StatusCode != 200 {
		t.Fatalf("%d for %s: %s", res.StatusCode, link, raw)
	}
	if h := res.Header.Get("Content-Disposition"); !strings.Contains(h, "quranprism-") || !strings.HasPrefix(h, "attachment") {
		t.Errorf("Content-Disposition %q", h)
	}
	r, err := zip.NewReader(strings.NewReader(raw), int64(len(raw)))
	if err != nil {
		t.Fatal(err)
	}
	files = map[string]string{}
	for _, f := range r.File {
		in, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		text, err := io.ReadAll(in)
		if err != nil {
			t.Fatal(err)
		}
		files[f.Name] = string(text)
	}
	return files, link
}

// PRV-1 to PRV-3.
func TestACopyOfOnesOwnData(t *testing.T) {
	p := startPlace(t)
	amina, yusuf := p.SignUp("amina@b.test", password), p.SignUp("yusuf@b.test", password)
	mark(amina, 2, 255, fields{"note_md": "a note of amina <3"})
	mark(yusuf, 3, 1, fields{"note_md": "a note of yusuf"})
	amina.Send(200, "PATCH", "/v1/me", fields{"ui_language": "fr"})
	if s := amina.Send(200, "GET", dataExport, nil); s["state"] != "none" || s["can_ask"] != true || s["file"] != nil {
		t.Errorf("before asking: %v", s)
	}
	amina.Refused(404, "data_export_not_found", "POST", dataExport+"/link", nil)

	s := p.copyOf(amina)
	if s["can_ask"] != false || s["next_at"] == nil || s["file"].(fields)["bytes"].(float64) < 100 {
		t.Errorf("ready: %v", s)
	}
	files, link := unpack(t, amina)
	data := map[string]any{}
	if err := json.Unmarshal([]byte(files["data.json"]), &data); err != nil || len(files) != 2 {
		t.Fatalf("%v in %v", err, files)
	}
	for _, needed := range []string{"amina@b.test", "a note of amina <3"} {
		if !strings.Contains(files["data.json"], needed) {
			t.Errorf("no %q in %s", needed, files["data.json"])
		}
	}
	if strings.Contains(files["data.json"], "+06:00") || !strings.Contains(files["data.json"], `Z"`) {
		t.Errorf("the README promises UTC: %s", files["data.json"])
	}
	if data["account"].(fields)["is_disabled"] != false {
		t.Errorf("%v", data["account"])
	}
	if strings.Contains(files["data.json"], "yusuf") {
		t.Errorf("somebody else is in it: %s", files["data.json"])
	}
	if !strings.Contains(files["README.txt"], "Vos données chez QuranPrism") {
		t.Errorf("README: %s", files["README.txt"])
	}
	if strings.Contains(files["README.txt"], "Autre chose") {
		t.Errorf("a part has no words: %s", files["README.txt"])
	}
	for part := range data {
		if !strings.Contains(files["README.txt"], "\n- "+part+"\n") {
			t.Errorf("the README says nothing about %s", part)
		}
	}
	if !strings.Contains(link, "X-Amz-Expires=300&") {
		t.Errorf("the address does not end after five minutes: %s", link)
	}

	mail := p.Mail.Next(t, "amina@b.test")
	export := p.Rows(`SELECT id::TEXT, object_key FROM data_exports`)[0]
	for _, never := range []string{export[0], export[1], "exports/", "X-Amz", ".zip", "token"} {
		if strings.Contains(mail.Text+mail.HTML+mail.Subject, never) {
			t.Errorf("%q in the mail %s", never, mail.Text)
		}
	}
	if !strings.Contains(mail.Text, "/fr/settings") || !strings.Contains(mail.Subject, "copie de vos données") {
		t.Errorf("mail %q: %s", mail.Subject, mail.Text)
	}

	// Nobody else gets it, and there is no way to ask for that of somebody.
	if s := yusuf.Send(200, "GET", dataExport, nil); s["state"] != "none" || s["file"] != nil {
		t.Errorf("Yusuf sees %v", s)
	}
	yusuf.Refused(404, "data_export_not_found", "POST", dataExport+"/link", nil)
	for _, r := range [][2]string{{"GET", dataExport}, {"POST", dataExport}, {"POST", dataExport + "/link"}, {"POST", deletion}} {
		p.Browser().Send(401, r[0], r[1], nil)
	}
	if res, _ := visit(t, "GET", strings.Split(link, "?")[0], "", ""); res.StatusCode != 403 {
		t.Errorf("without a signature: %d", res.StatusCode)
	}

	amina.Refused(429, "data_export_too_soon", "POST", dataExport, nil)
	if s := amina.Header.Get("Retry-After"); s == "" {
		t.Error("no Retry-After")
	}
	p.later(aDay + time.Minute)
	first := export[1]
	amina.Send(202, "POST", dataExport, nil)
	eventually(t, "only the newest copy is kept", func() bool { return len(p.copies(export[0])) == 0 })
	if s := p.ready(amina); s["state"] != "ready" || p.Count(`SELECT COUNT(*) FROM data_exports WHERE object_key = $1`, first) != 0 {
		t.Errorf("after the second: %v", s)
	}

	// Seven days later it cannot be fetched, also before the job has removed it.
	second := p.Rows(`SELECT id::TEXT FROM data_exports WHERE state = 'ready'`)[0][0]
	p.later(7*aDay - time.Minute)
	unpack(t, amina)
	p.later(2 * time.Minute)
	if s := amina.Send(200, "GET", dataExport, nil); s["state"] != "expired" || s["file"] != nil || s["can_ask"] != true {
		t.Errorf("after seven days: %v", s)
	}
	amina.Refused(404, "data_export_not_found", "POST", dataExport+"/link", nil)
	if s := p.do("privacy.clean"); s != "completed" || len(p.copies(second)) != 0 {
		t.Errorf("%s, and left: %v", s, p.copies(second))
	}
	if n := p.Count(`SELECT COUNT(*) FROM data_exports WHERE state = 'expired' AND object_key IS NULL`); n != 2 {
		t.Errorf("%d rows say that it is gone", n)
	}
}

func TestAskingForACopyManyTimesAtOnce(t *testing.T) {
	p := startPlace(t)
	p.StopWorker()
	b := p.signUpAndStop("amina@b.test")
	var wg sync.WaitGroup
	var taken, refused atomic.Int32
	for range 12 {
		device := p.Browser()
		device.ActAs(b)
		wg.Go(func() {
			switch status, out := device.Do("POST", dataExport, nil); {
			case status == 202:
				taken.Add(1)
			case status == 409 && out["code"] == "data_export_running":
				refused.Add(1)
			}
		})
	}
	wg.Wait()
	if taken.Load() != 1 || refused.Load() != 11 || p.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'privacy.export'`) != 1 {
		t.Errorf("%d taken, %d refused", taken.Load(), refused.Load())
	}
	p.StartWorker()
	p.ready(b)
}

// signUpAndStop is SignUp without a worker for the mails.
func (p *home) signUpAndStop(address string) *apptest.Browser {
	p.t.Helper()
	p.StartWorker()
	b := p.SignUp(address, password)
	p.StopWorker()
	return b
}

// It says so to the person, and they need not wait for a day.
func TestACopyThatFails(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	broken := true
	p.at(func(step string) {
		if broken && step == "copy written" {
			panic("the disk is broken")
		}
	})
	b.Send(202, "POST", dataExport, nil)
	var s fields
	eventually(t, "it fails", func() bool { s = b.Send(200, "GET", dataExport, nil); return s["state"] == "failed" })
	if s["can_ask"] != true || s["next_at"] != nil {
		t.Errorf("%v", s)
	}
	if mail := p.Mail.Next(t, "amina@b.test"); !strings.Contains(mail.Subject, "could not be made") {
		t.Errorf("%q", mail.Subject)
	}
	broken = false
	p.copyOf(b)

	// One whose job is lost for good is given up after a day.
	p.later(2 * aDay)
	p.StopWorker()
	b.Send(202, "POST", dataExport, nil)
	p.Exec(`DELETE FROM river_job WHERE kind = 'privacy.export'`)
	p.StartWorker()
	p.later(aDay - time.Hour)
	if s := b.Send(200, "GET", dataExport, nil); s["state"] != "preparing" || s["can_ask"] != false {
		t.Errorf("after 23 hours: %v", s)
	}
	p.later(2 * time.Hour)
	if s := b.Send(200, "GET", dataExport, nil); s["state"] != "failed" || s["can_ask"] != true {
		t.Errorf("after a day: %v", s)
	}
	if s := p.do("privacy.clean"); s != "completed" || p.Count(`SELECT COUNT(*) FROM data_exports WHERE state = 'preparing'`) != 0 {
		t.Errorf("%s, and it is still being prepared", s)
	}
	p.Mail.Next(t, "amina@b.test") // of the second, that it is ready
	if mail := p.Mail.Next(t, "amina@b.test"); !strings.Contains(mail.Subject, "could not be made") {
		t.Errorf("%q", mail.Subject)
	}
}

// It is given up while its job is still at work, slower than a day. The file that comes after all
// belongs to nobody.
func TestACopyThatComesTooLate(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	p.at(func(step string) {
		if step == "copy stored" {
			p.Exec(`UPDATE data_exports SET state = 'failed'`)
		}
	})
	b.Send(202, "POST", dataExport, nil)
	eventually(t, "the job ends", func() bool {
		return p.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'privacy.export' AND state = 'completed'`) == 1
	})
	if left := p.copies(p.Rows(`SELECT id::TEXT FROM data_exports`)[0][0]); len(left) != 0 {
		t.Errorf("left: %v", left)
	}
	if s := b.Send(200, "GET", dataExport, nil); s["state"] != "failed" || s["file"] != nil {
		t.Errorf("%v", s)
	}
}

// A worker dies at each step in turn. There is a copy at the end, one file, and one mail.
func TestTheWorkerDiesWhileItMakesACopy(t *testing.T) {
	p := startPlace(t)
	for i, step := range []string{"copy written", "copy stored", "copy kept"} {
		address := fmt.Sprintf("amina%d@b.test", i)
		b := p.SignUp(address, password)
		var once sync.Once
		died := false
		p.at(func(at string) {
			if at == step {
				once.Do(func() { died = true; panic("killed at " + step) })
			}
		})
		p.copyOf(b)
		if !died {
			t.Fatalf("never at %q", step)
		}
		unpack(t, b)
		p.Mail.Next(t, address)
		p.Mail.None(t, address)
		id := p.Rows(`SELECT id::TEXT FROM data_exports ORDER BY requested_at DESC LIMIT 1`)[0][0]
		p.later(3 * time.Hour) // the file of the first try is old enough to be nobody's
		if p.do("privacy.clean"); len(p.copies(id)) != 1 {
			t.Errorf("killed at %q there are the files %v", step, p.copies(id))
		}
		unpack(t, b)
	}
	// And while it removes one.
	var once sync.Once
	p.at(func(at string) {
		if at == "copy removed" {
			once.Do(func() { panic("killed") })
		}
	})
	p.later(8 * aDay)
	if s := p.do("privacy.clean"); s != "completed" || p.Count(`SELECT COUNT(*) FROM data_exports WHERE state <> 'expired'`) != 0 {
		t.Errorf("%s, and not every row says that its file is gone", s)
	}
}

// PRV-4, S89.
func TestLeaving(t *testing.T) {
	p := startPlace(t)
	amina, yusuf := p.SignUp("amina@b.test", password), p.SignUp("yusuf@b.test", password)
	id, friend := myID(amina), myID(yusuf)
	phone := p.Browser()
	phone.SignIn("amina@b.test", password)
	p.Exec(`INSERT INTO notifications (recipient_user_id, type, entity_type, entity_id, actor_user_id, actors)
		VALUES ($2, 'playlist_shared_to_you', 'playlist', gen_random_uuid(), $1, ARRAY[$1::UUID])`, id, friend)
	p.copyOf(amina)
	p.Mail.Next(t, "amina@b.test")
	amina.Send(202, "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": "new@b.test"})
	oldLink, newLink := p.Mail.Token(t, "amina@b.test"), p.Mail.Token(t, "new@b.test")
	seen := func() string { return names(lines(yusuf, "")[0]) }
	if seen() != "Amina" {
		t.Fatalf("Yusuf sees %q", seen())
	}

	amina.Send(422, "POST", deletion, fields{})
	amina.Send(400, "POST", deletion, nil)
	amina.Refused(422, "password_mismatch", "POST", deletion, fields{"current_password": "wrong password"})
	phone.Send(200, "GET", "/v1/me", nil)
	if p.Count(`SELECT COUNT(*) FROM users WHERE deletion_requested_at IS NOT NULL`) != 0 {
		t.Fatal("somebody leaves without the password")
	}

	out := amina.Send(202, "POST", deletion, fields{"current_password": password})
	from, err := time.Parse(time.RFC3339, out["deleted_from"].(string))
	if err != nil || time.Until(from).Round(time.Hour) != 30*aDay || out["grace_days"] != float64(30) {
		t.Errorf("%v: %v", out, err)
	}
	if len(amina.Cookies()) != 0 {
		t.Error("the browser keeps its session")
	}
	for _, r := range [][2]string{{"PATCH", "/v1/me"}, {"POST", dataExport}, {"GET", dataExport}, {"POST", dataExport + "/link"}, {"POST", "/v1/auth/refresh"}} {
		body := fields{"name": "x"}
		if r[0] == "GET" || r[1] != "/v1/me" {
			body = nil
		}
		if status, _ := phone.Do(r[0], r[1], bodyOrNil(body)); status != 401 {
			t.Errorf("%s %s on another device: %d", r[0], r[1], status)
		}
	}
	if n := p.Count(`SELECT COUNT(*) FROM refresh_sessions WHERE revoked_at IS NULL`); n != 1 { // that of Yusuf
		t.Errorf("%d sessions are open, and they go on when the account comes back", n)
	}
	for _, link := range []string{oldLink, newLink} {
		p.Browser().Refused(400, "invalid_token", "POST", "/v1/auth/confirm-email-change", fields{"token": link})
	}
	mail := p.Mail.Next(t, "amina@b.test")
	if !strings.Contains(mail.Text, from.UTC().Format("2 January 2006")) || !strings.Contains(mail.Text, "/en/sign-in") {
		t.Errorf("%q: %s", mail.Subject, mail.Text)
	}
	if seen() == "Amina" {
		t.Error("the name is still shown to others")
	}
	if p.Count(`SELECT COUNT(*) FROM present_people WHERE id = $1`, id) != 0 {
		t.Error("others still find the account")
	}

	// A new password by itself does not bring it back, and neither does a wrong one.
	b := p.Browser()
	b.Send(401, "POST", "/v1/auth/login", fields{"email": "amina@b.test", "password": "wrong password"})
	b.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": "amina@b.test"})
	b.Send(204, "POST", "/v1/auth/reset-password", fields{"token": p.Mail.Token(t, "amina@b.test"), "new_password": "the second password"})
	if p.Count(`SELECT COUNT(*) FROM users WHERE deletion_requested_at IS NOT NULL`) != 1 {
		t.Error("a new password cancels the deletion")
	}
	p.Mail.None(t, "amina@b.test")
	if out := b.Send(200, "POST", "/v1/auth/login", fields{"email": "amina@b.test", "password": "the second password"}); out["deletion_cancelled"] != true {
		t.Errorf("the answer does not say that the account stays: %v", out)
	}
	if mail := p.Mail.Next(t, "amina@b.test"); !strings.Contains(mail.Subject, "stays") {
		t.Errorf("%q", mail.Subject)
	}
	if seen() != "Amina" {
		t.Errorf("back, and Yusuf sees %q", seen())
	}
	if out := p.Browser().Send(200, "POST", "/v1/auth/login", fields{"email": "amina@b.test", "password": "the second password"}); out["deletion_cancelled"] != nil {
		t.Errorf("the second sign-in: %v", out)
	}
	unpack(t, b) // the copy is still there
	p.later(40 * aDay)
	p.do("privacy.erase")
	if p.Count(`SELECT COUNT(*) FROM users`) != 2 {
		t.Error("somebody who came back was erased")
	}
}

func bodyOrNil(f fields) any {
	if f == nil {
		return nil
	}
	return f
}

func myID(b *apptest.Browser) string { return b.Send(200, "GET", "/v1/me", nil)["id"].(string) }

// S27, S89.
func TestTheLastAdministratorCannotLeave(t *testing.T) {
	p := startPlace(t)
	amina, yusuf := p.SignUp("amina@b.test", password), p.SignUp("yusuf@b.test", password)
	p.Grant("amina@b.test", "Admin", "group:update")
	amina.Refused(409, "last_admin_protected", "POST", deletion, fields{"current_password": password})
	p.Exec(`INSERT INTO group_user (group_id, user_id) SELECT g.id, u.id FROM groups g, users u WHERE u.email = 'yusuf@b.test'`)
	// Both at once: one of them has to stay.
	var wg sync.WaitGroup
	var left atomic.Int32
	for _, b := range []*apptest.Browser{amina, yusuf} {
		wg.Go(func() {
			if status, _ := b.Do("POST", deletion, fields{"current_password": password}); status == 202 {
				left.Add(1)
			}
		})
	}
	wg.Wait()
	if left.Load() != 1 {
		t.Errorf("%d of two administrators could leave", left.Load())
	}
}

// Guessing the password here is no way around the lockout of the sign-in.
func TestGuessingThePasswordAtTheDeletion(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	for range 10 {
		b.Send(422, "POST", deletion, fields{"current_password": "wrong password"})
	}
	b.Refused(429, "rate_limited", "POST", deletion, fields{"current_password": password})
}

// everywhere says where a text stands: all tables, the jobs, Redis and both buckets.
func (p *home) everywhere(text string) []string {
	p.t.Helper()
	ctx := p.t.Context()
	var found []string
	for table, n := range traces(p.App, text) {
		found = append(found, fmt.Sprintf("%s: %d", table, n))
	}
	if n := p.Count(`SELECT COUNT(*) FROM river_job j WHERE to_jsonb(j)::TEXT ILIKE '%' || $1 || '%'`, text); n > 0 {
		found = append(found, fmt.Sprintf("river_job: %d", n))
	}
	for _, key := range p.rdb.Keys(ctx, "*").Val() {
		value := p.rdb.Dump(ctx, key).Val()
		if strings.Contains(key, text) || strings.Contains(value, text) || strings.Contains(key, fmt.Sprintf("%x", sha256.Sum256([]byte(text)))) {
			found = append(found, "redis: "+key)
		}
	}
	for _, bucket := range []storage.Bucket{storage.Private, storage.Public} {
		for o, err := range p.JobFiles.List(ctx, bucket, "") {
			if err != nil {
				p.t.Fatal(err)
			}
			if strings.Contains(o.Key, text) {
				found = append(found, "store: "+o.Key)
			}
		}
	}
	return found
}

// logTo keeps what is logged from now on. Call it before the App starts.
func logTo(t *testing.T) (read func() string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "log")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	stdout := os.Stdout
	os.Stdout = f
	t.Cleanup(func() { os.Stdout = stdout; _ = f.Close() })
	return func() string {
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
}

// PRV-5 to PRV-8: 30 days later nothing knows them any more.
func TestLeavingForGood(t *testing.T) {
	log := logTo(t)
	p := startPlace(t)
	amina, id := leaveTraces(t, p.App, "amina-khadija@b.test")
	_, other := leaveTraces(t, p.App, "yusuf@b.test")
	amina.Send(200, "PATCH", "/v1/me", fields{"name": "Khadija bint Amina"})
	p.copyOf(amina)
	export := p.Rows(`SELECT id::TEXT FROM data_exports WHERE state = 'ready'`)[0][0]
	p.Browser().Send(401, "POST", "/v1/auth/login", fields{"email": "amina-khadija@b.test", "password": "wrong password"})
	for range 3 { // for the limit of the mailbox
		p.Browser().Send(202, "POST", "/v1/auth/resend-verification", fields{"email": "amina-khadija@b.test"})
	}
	p.Grant("yusuf@b.test", "Admin", "group:update")
	amina.Send(202, "POST", deletion, fields{"current_password": password})
	p.Browser().Send(202, "POST", "/v1/auth/forgot-password", fields{"email": "amina-khadija@b.test"})

	for text, places := range map[string][]string{id.String(): {"users", "audit_log", "river_job", "redis"}, "amina-khadija@b.test": {"users", "login_attempts", "redis"}} {
		where := fmt.Sprint(p.everywhere(text))
		for _, needed := range places {
			if !strings.Contains(where, needed) {
				t.Errorf("%q does not stand in %s, so this test proves nothing about it: %s", text, needed, where)
			}
		}
	}
	yusufBefore := traces(p.App, other.String())
	entries := p.Count(`SELECT COUNT(*) FROM audit_log`)

	p.later(30*aDay - 2*time.Minute)
	if p.do("privacy.erase"); p.Count(`SELECT COUNT(*) FROM users WHERE id = $1`, id) != 1 {
		t.Fatal("erased before the 30 days are over")
	}
	// The mails until now are read, so that the last one is the last one.
	eventually(t, "no job is waiting", func() bool {
		return p.Count(`SELECT COUNT(*) FROM river_job WHERE state NOT IN ('completed', 'scheduled', 'discarded')`) == 0
	})
	for {
		if _, more := p.Mail.Any("amina-khadija@b.test"); !more {
			break
		}
	}
	p.later(3 * time.Minute)
	p.at(func(step string) {
		if step == "copies removed" { // too late, and it writes the address down once more
			p.Browser().Send(401, "POST", "/v1/auth/login", fields{"email": "amina-khadija@b.test", "password": password})
		}
	})
	if s := p.do("privacy.erase"); s != "completed" {
		t.Fatal(s)
	}
	mail := p.Mail.Next(t, "amina-khadija@b.test")
	if !strings.Contains(mail.Subject, "is deleted") || strings.Contains(mail.Text, "http") || strings.Contains(mail.HTML, "href") {
		t.Errorf("the last mail is %q: %s", mail.Subject, mail.Text)
	}
	p.erasuresDone()
	p.Mail.None(t, "amina-khadija@b.test")
	for _, text := range []string{id.String(), "amina-khadija@b.test", "Khadija bint Amina", export} {
		if where := p.everywhere(text); len(where) != 0 {
			t.Errorf("%q still stands in %v", text, where)
		}
	}
	if left := p.copies(export); len(left) != 0 {
		t.Errorf("the archive is still there: %v", left)
	}
	if after := traces(p.App, other.String()); fmt.Sprint(after) != fmt.Sprint(yusufBefore) {
		t.Errorf("of somebody else there was %v and is %v", yusufBefore, after)
	}
	if n := p.Count(`SELECT COUNT(*) FROM audit_log`); n != entries+1 {
		t.Errorf("the audit log had %d entries and has %d", entries, n)
	}
	if n := p.Count(`SELECT COUNT(*) FROM audit_log WHERE action = 'user.erase' AND actor_kind = 'system' AND subject_id IS NULL AND changes ? 'reason'`); n != 1 {
		t.Errorf("%d entries say that somebody was erased", n)
	}
	for _, never := range []string{"amina-khadija", "Khadija", id.String()} {
		for line := range strings.Lines(log()) {
			if strings.Contains(line, never) {
				t.Errorf("%q in the log: %s", never, line)
				break
			}
		}
	}

	// The same address begins anew.
	again := p.SignUp("amina-khadija@b.test", "another password")
	if page := again.Send(200, "GET", "/v1/me/bookmarks", nil); len(page["items"].([]any)) != 0 {
		t.Errorf("a new account finds %v", page)
	}
	if s := again.Send(200, "GET", dataExport, nil); s["state"] != "none" {
		t.Errorf("a new account finds the copy %v", s)
	}
	if again.Send(200, "GET", "/v1/me", nil)["id"] == id.String() {
		t.Error("the old id came back")
	}
}

// A worker dies at each step of an erasing. In the end everything is gone, and one mail went out,
// or two with the same id.
func TestTheWorkerDiesWhileItErases(t *testing.T) {
	p := startPlace(t)
	for i, step := range []string{"rows erased", "rows gone", "jobs forgotten", "copies removed", "limits forgotten", "goodbye said"} {
		address := fmt.Sprintf("amina%d@b.test", i)
		b := p.SignUp(address, password)
		id := myID(b)
		p.copyOf(b)
		p.Mail.Next(t, address)
		export := p.Rows(`SELECT id::TEXT FROM data_exports`)[0][0]
		b.Send(202, "POST", deletion, fields{"current_password": password})
		p.Mail.Next(t, address)
		p.later(31 * aDay)
		var once sync.Once
		p.at(func(at string) {
			if at == step {
				once.Do(func() { panic("killed at " + step) })
			}
		})
		if s := p.do("privacy.erase"); s != "completed" {
			t.Fatalf("killed at %q: %s", step, s)
		}
		p.erasuresDone()
		if mail := p.Mail.Next(t, address); !strings.Contains(mail.Subject, "is deleted") {
			t.Errorf("killed at %q: %q", step, mail.Subject)
		}
		for _, text := range []string{id, address, export} {
			if where := p.everywhere(text); len(where) != 0 {
				t.Errorf("killed at %q, %q still stands in %v", step, text, where)
			}
		}
	}
}

// moves gives somebody another address, as they would do it.
func (p *home) moves(b *apptest.Browser, from, to string) {
	p.t.Helper()
	b.Send(202, "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": to})
	for _, address := range []string{from, to} {
		b.Send(200, "POST", "/v1/auth/confirm-email-change", fields{"token": p.Mail.Token(p.t, address)})
	}
}

// PRV-1, PRV-5: what was done under an address that somebody had before is theirs as well, and
// what others do under the same address is not.
func TestAnAddressChangesHands(t *testing.T) {
	p := startPlace(t)
	amina := p.SignUp("one@b.test", password)
	p.moves(amina, "one@b.test", "two@b.test")
	p.Browser().SignIn("two@b.test", password)
	p.moves(amina, "two@b.test", "three@b.test")
	yusuf := p.SignUp("one@b.test", password) // it was free
	for _, address := range []string{"one@b.test", "two@b.test", "three@b.test", "nobody@b.test"} {
		p.Browser().Refused(401, "invalid_credentials", "POST", "/v1/auth/login", fields{"email": address, "password": "wrong password"})
	}
	attempts := func(b *apptest.Browser) string {
		t.Helper()
		p.copyOf(b)
		files, _ := unpack(t, b)
		var data struct {
			SignIn struct {
				Attempts []struct{ Email string }
			} `json:"sign_in"`
		}
		if err := json.Unmarshal([]byte(files["data.json"]), &data); err != nil {
			t.Fatal(err)
		}
		of := map[string]int{}
		for _, a := range data.SignIn.Attempts {
			of[a.Email]++
		}
		return fmt.Sprint(of)
	}
	if got := attempts(amina); got != "map[one@b.test:1 three@b.test:1 two@b.test:2]" {
		t.Errorf("hers: %s", got)
	}
	if got := attempts(yusuf); got != "map[one@b.test:2]" {
		t.Errorf("his: %s", got)
	}
	// Mails that wait: to her, under an address of before, and to him.
	for _, address := range []string{"Two@b.test", "three@b.test", "one@b.test"} {
		p.Exec(`INSERT INTO river_job (kind, args, max_attempts, state, scheduled_at) VALUES ('auth.link', jsonb_build_object('email', $1::TEXT), 5, 'scheduled', NOW() + INTERVAL '1 day')`, address)
	}

	amina.Send(202, "POST", deletion, fields{"current_password": password})
	p.later(31 * aDay)
	p.at(func(step string) {
		if step != "copies removed" {
			return
		}
		for more := true; more; { // or the link of the sign-up is looked for in an older mail
			_, more = p.Mail.Any("three@b.test")
		}
		// Her address is free. Somebody tries it, and then takes it.
		p.Browser().Send(401, "POST", "/v1/auth/login", fields{"email": "three@b.test", "password": password})
		p.SignUp("three@b.test", password)
	})
	p.do("privacy.erase")
	p.erasuresDone()
	if left := fmt.Sprint(p.Rows(`SELECT a.email::TEXT || ' ' || COALESCE(u.email::TEXT, '-') FROM login_attempts a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.email, u.email, a.created_at`)); left !=
		"[[nobody@b.test -] [one@b.test one@b.test] [one@b.test one@b.test] [three@b.test three@b.test] [three@b.test -]]" {
		t.Errorf("attempts: %s", left)
	}
	if left := fmt.Sprint(p.Rows(`SELECT args ->> 'email' FROM river_job WHERE state = 'scheduled' AND args ? 'email'`)); left != "[[one@b.test]]" {
		t.Errorf("mails that wait: %s", left)
	}
}

// The job that finishes an erasure is lost for good. The next day starts it again.
func TestAnErasureThatWasNotFinished(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	p.copyOf(b)
	export := p.Rows(`SELECT id::TEXT FROM data_exports`)[0][0]
	b.Send(202, "POST", deletion, fields{"current_password": password})
	p.Mail.Next(t, "amina@b.test")
	p.Mail.Next(t, "amina@b.test")
	p.later(31 * aDay)
	broken := true
	p.at(func(step string) {
		if broken && step == "jobs forgotten" {
			panic("no")
		}
	})
	p.do("privacy.erase")
	if len(p.copies(export)) != 1 || p.Count(`SELECT COUNT(*) FROM erasures`) != 1 {
		t.Fatalf("it was finished after all: %v, %v", p.copies(export), p.Rows(`SELECT kind || ' ' || state::TEXT || ' ' || attempt || ' ' || COALESCE(array_to_string(errors, ' '), '') FROM river_job`))
	}
	p.Exec(`DELETE FROM river_job`)
	broken = false
	p.later(aDay)
	p.do("privacy.erase")
	p.erasuresDone()
	if len(p.copies(export)) != 0 {
		t.Error("the archive is still there")
	}
	p.Mail.Next(t, "amina@b.test")
}

// brokenStore is the store with a switch: while it is off, it answers every call with an error.
func brokenStore(t *testing.T) (*home, *atomic.Bool) {
	t.Helper()
	storagetest.Env(t)
	real, err := url.Parse(os.Getenv("S3_ENDPOINT"))
	if err != nil {
		t.Fatal(err)
	}
	var off atomic.Bool
	// With the Host as it came: it is part of the signature.
	proxy := &httputil.ReverseProxy{Rewrite: func(r *httputil.ProxyRequest) {
		r.Out.URL.Scheme, r.Out.URL.Host, r.Out.Host = real.Scheme, real.Host, r.In.Host
	}}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if off.Load() {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		proxy.ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)
	return startAt(t, srv.URL), &off
}

// The store is away while somebody is erased, for one try or for many. Its error names the copy,
// and must not keep the erasure from ending once the store is back.
func TestTheStoreIsAwayWhileSomebodyIsErased(t *testing.T) {
	p, off := brokenStore(t)
	for i, tries := range []int{1, 5} {
		address := fmt.Sprintf("amina%d@b.test", i)
		b := p.SignUp(address, password)
		id := myID(b)
		p.copyOf(b)
		p.Mail.Next(t, address)
		export := p.Rows(`SELECT id::TEXT FROM data_exports`)[0][0]
		b.Send(202, "POST", deletion, fields{"current_password": password})
		p.Mail.Next(t, address)
		p.later(31 * aDay)
		off.Store(true)
		if s := p.do("privacy.erase"); s != "completed" {
			t.Fatal(s)
		}
		eventually(t, "the job has failed", func() bool {
			return p.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'privacy.finish_erasure' AND COALESCE(array_length(errors, 1), 0) >= $1`, tries) == 1
		})
		if p.Count(`SELECT COUNT(*) FROM erasures`) != 1 || p.Count(`SELECT COUNT(*) FROM river_job WHERE errors::TEXT LIKE '%' || $1 || '%'`, export) != 0 {
			t.Errorf("after %d failures: %v", tries, p.Rows(`SELECT kind || ' ' || state::TEXT || ' ' || COALESCE(array_to_string(errors, ' '), '') FROM river_job`))
		}
		off.Store(false)
		p.erasuresDone()
		if mail := p.Mail.Next(t, address); !strings.Contains(mail.Subject, "is deleted") {
			t.Errorf("%q", mail.Subject)
		}
		if left := p.copies(export); len(left) != 0 {
			t.Errorf("the archive is still there: %v", left)
		}
		for _, text := range []string{id, address, export} {
			if where := p.everywhere(text); len(where) != 0 {
				t.Errorf("%q still stands in %v", text, where)
			}
		}
	}
}

// Whatever a job has failed with, it does not wait for itself. A panic is kept as it is.
func TestAnErasureDoesNotWaitForItself(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	id := myID(b)
	b.Send(202, "POST", deletion, fields{"current_password": password})
	p.later(31 * aDay)
	var once sync.Once
	p.at(func(step string) {
		if step == "jobs forgotten" {
			once.Do(func() { panic("no luck with " + id) })
		}
	})
	p.do("privacy.erase")
	p.erasuresDone()
}

// The clock of one machine is wrong. The 30 days are those of the database, whoever starts them
// and whoever ends them.
func TestAWrongClockErasesNobody(t *testing.T) {
	p := startPlace(t)
	leaves := func(address string) {
		from := p.SignUp(address, password).Send(202, "POST", deletion, fields{"current_password": password})["deleted_from"].(string)
		if at, err := time.Parse(time.RFC3339, from); err != nil || time.Until(at)-30*aDay > time.Minute || time.Until(at)-30*aDay < -time.Minute {
			t.Errorf("%s is deleted from %s", address, from)
		}
	}
	there := func() string { return fmt.Sprint(p.Rows(`SELECT email::TEXT FROM users ORDER BY 1`)) }
	leaves("amina@b.test")
	p.Exec(`INSERT INTO login_attempts (email, succeeded) VALUES ('nobody@b.test', FALSE)`)
	p.wrong.Store(int64(40 * aDay))
	p.do("privacy.erase")
	p.do("privacy.clean")
	if there() != "[[amina@b.test]]" || p.Count(`SELECT COUNT(*) FROM login_attempts WHERE email = 'nobody@b.test'`) != 1 {
		t.Errorf("a clock 40 days ahead: %s", there())
	}
	leaves("yusuf@b.test")
	p.wrong.Store(int64(-40 * aDay))
	leaves("maryam@b.test")
	p.do("privacy.erase")
	if there() != "[[amina@b.test] [maryam@b.test] [yusuf@b.test]]" {
		t.Errorf("a clock 40 days behind: %s", there())
	}
	p.later(31 * aDay)
	p.do("privacy.erase")
	p.erasuresDone()
	if there() != "[]" {
		t.Errorf("after the 30 days: %s", there())
	}
}

// The mailbox is gone. The address is not kept for ever because of that.
func TestTheLastMailCannotBeSent(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	b.Send(202, "POST", deletion, fields{"current_password": password})
	p.Mail.Next(t, "amina@b.test")
	p.later(31 * aDay)
	p.Mail.Refuse(fmt.Errorf("no such mailbox"))
	p.do("privacy.erase")
	eventually(t, "the mail is tried", func() bool {
		return p.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'privacy.finish_erasure' AND attempt > 1`) == 1
	})
	if p.Count(`SELECT COUNT(*) FROM erasures`) != 1 {
		t.Error("given up at once")
	}
	p.later(3 * aDay)
	p.do("privacy.erase")
	p.erasuresDone()
}

// One who cannot be erased holds nobody else up, and is tried again the next day.
func TestOneWhoCannotBeErased(t *testing.T) {
	p := startPlace(t)
	for _, name := range []string{"amina", "yusuf"} {
		p.SignUp(name+"@b.test", password).Send(202, "POST", deletion, fields{"current_password": password})
	}
	p.Exec(`CREATE FUNCTION not_her() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'not %', OLD.id; END $$`)
	p.Exec(`CREATE TRIGGER not_her BEFORE DELETE ON users FOR EACH ROW WHEN (OLD.email = 'amina@b.test') EXECUTE FUNCTION not_her()`)
	drop := sync.OnceFunc(func() {
		if _, err := p.Pool.Exec(context.WithoutCancel(t.Context()), `DROP FUNCTION IF EXISTS not_her CASCADE`); err != nil {
			t.Error(err)
		}
	})
	defer drop()
	p.later(31 * aDay)
	if s := p.do("privacy.erase"); s != "discarded" {
		t.Errorf("nobody hears of it: %s", s)
	}
	if left := fmt.Sprint(p.Rows(`SELECT email::TEXT FROM users`)); left != "[[amina@b.test]]" {
		t.Errorf("left: %s", left)
	}
	if n := p.Count(`SELECT COUNT(*) FROM river_job j, users u WHERE j.errors::TEXT LIKE '%' || u.id || '%'`); n != 0 {
		t.Error("the job keeps the id of whom it could not erase")
	}
	drop()
	if s := p.do("privacy.erase"); s != "completed" || p.Count(`SELECT COUNT(*) FROM users`) != 0 {
		t.Errorf("the next day: %s", s)
	}
}

// Whoever signs in at the last moment wins or loses as a whole.
func TestSigningInWhileOneIsErased(t *testing.T) {
	for range 8 {
		p := startPlace(t)
		b := p.SignUp("amina@b.test", password)
		mark(b, 2, 255, nil)
		b.Send(202, "POST", deletion, fields{"current_password": password})
		p.later(31 * aDay)
		var wg sync.WaitGroup
		var status int
		var out fields
		device := p.Browser()
		p.at(func(step string) {
			if step == "rows erased" { // nothing is committed yet
				wg.Go(func() {
					status, out = device.Do("POST", "/v1/auth/login", fields{"email": "amina@b.test", "password": password})
				})
				time.Sleep(50 * time.Millisecond)
			}
		})
		p.do("privacy.erase")
		wg.Wait()
		if status != 401 || p.Count(`SELECT COUNT(*) FROM users`)+p.Count(`SELECT COUNT(*) FROM refresh_sessions`) != 0 {
			t.Fatalf("too late: %d %v", status, out)
		}
	}

	// The other order: the job has its list, and then somebody on it signs in.
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	mark(b, 2, 255, nil)
	b.Send(202, "POST", deletion, fields{"current_password": password})
	p.later(31 * aDay)
	id := p.Rows(`SELECT id::TEXT FROM users`)[0][0]
	goOn := held(t, p.App, func(tx db.Tx) error {
		_, err := tx.Pgx.Exec(t.Context(), `SELECT 1 FROM users WHERE id = $1::UUID FOR UPDATE`, id)
		return err
	})
	device := p.Browser()
	signedIn := make(chan int, 1)
	go func() {
		status, _ := device.Do("POST", "/v1/auth/login", fields{"email": "amina@b.test", "password": password})
		signedIn <- status
	}()
	eventually(t, "the sign-in waits", func() bool { return waiting(p.App) == 1 })
	done := make(chan string, 1)
	go func() { done <- p.do("privacy.erase") }()
	eventually(t, "the erasing waits behind it", func() bool { return waiting(p.App) == 2 })
	goOn()
	if status, state := <-signedIn, <-done; status != 200 || state != "completed" {
		t.Fatalf("signed in: %d, erased: %s", status, state)
	}
	if page := device.Send(200, "GET", "/v1/me/bookmarks", nil); len(page["items"].([]any)) != 1 {
		t.Errorf("signed in, and the bookmarks are %v", page)
	}
}

func waiting(a *apptest.App) int {
	return a.Count(`SELECT COUNT(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()`)
}

// A copy is being made while its person is erased. The file of it does not outlive them.
func TestErasingBesideACopy(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	reached, goOn := make(chan struct{}), make(chan struct{})
	var once sync.Once
	p.at(func(step string) {
		if step == "copy stored" {
			once.Do(func() { close(reached); <-goOn })
		}
	})
	b.Send(202, "POST", dataExport, nil)
	<-reached
	export := p.Rows(`SELECT id::TEXT FROM data_exports`)[0][0]
	if len(p.copies(export)) != 1 {
		t.Fatal("the file is not there yet")
	}
	b.Send(202, "POST", deletion, fields{"current_password": password})
	p.later(31 * aDay)
	p.do("privacy.erase")
	time.Sleep(300 * time.Millisecond)
	if p.Count(`SELECT COUNT(*) FROM erasures`) != 1 {
		t.Error("finished while a job still works on the copy")
	}
	close(goOn)
	eventually(t, "the job removes its own file", func() bool { return len(p.copies(export)) == 0 })
	p.Exec(`UPDATE river_job SET scheduled_at = NOW(), state = 'available' WHERE kind = 'privacy.finish_erasure' AND state <> 'running'`)
	p.erasuresDone()
	if where := p.everywhere(export); len(where) != 0 {
		t.Errorf("the copy still stands in %v", where)
	}
}

// 100 people are erased while others write, share and sign in. Nobody else loses anything, and
// nothing ends in an error.
func TestErasingAHundredBesideEverybodyElse(t *testing.T) {
	p := startPlace(t)
	friends := make([]*apptest.Browser, 4)
	friendIDs := make([]string, len(friends))
	for i := range friends {
		friends[i] = p.SignUp(fmt.Sprintf("friend%d@b.test", i), password)
		friendIDs[i] = myID(friends[i])
	}
	p.Exec(`INSERT INTO users (email, name, password_hash, email_verified_at, deletion_requested_at)
		SELECT 'leaving' || n || '@b.test', 'Leaving ' || n, u.password_hash, NOW(), NOW() FROM generate_series(1, 100) n, users u WHERE u.email = 'friend0@b.test'`)
	p.Exec(`INSERT INTO notifications (recipient_user_id, type, entity_type, entity_id, actor_user_id, actors)
		SELECT f.id, 'playlist_shared_to_you', 'playlist', gen_random_uuid(), l.id, ARRAY[l.id, f.id]
		FROM users l, users f WHERE l.deletion_requested_at IS NOT NULL AND f.deletion_requested_at IS NULL`)
	p.Exec(`INSERT INTO login_attempts (email, succeeded) SELECT email, TRUE FROM users WHERE deletion_requested_at IS NOT NULL`)
	leaving := map[string]uuid.UUID{}
	for _, r := range p.Rows(`SELECT email::TEXT, id::TEXT FROM users WHERE deletion_requested_at IS NOT NULL`) {
		leaving[r[0]] = uuid.MustParse(r[1])
	}
	p.later(31 * aDay)

	ctx, stop := context.WithCancel(t.Context())
	var wg sync.WaitGroup
	var marked [4]atomic.Int32
	var tried, back sync.Map
	for i, b := range friends {
		wg.Go(func() {
			for n := 0; ctx.Err() == nil; n++ {
				if status, out := b.Do("POST", "/v1/me/bookmarks", fields{"surah": 2, "ayah": n%286 + 1}); status == 201 {
					marked[i].Add(1)
				} else if status != 409 {
					t.Errorf("a friend writes: %d %v", status, out)
				}
				if status, out := b.Do("GET", inbox, nil); status != 200 {
					t.Errorf("a friend reads: %d %v", status, out)
				}
			}
		})
	}
	for n := range 8 { // some come back at the last moment
		wg.Go(func() {
			address := fmt.Sprintf("leaving%d@b.test", 100-n)
			tried.Store(address, true)
			if status, _ := p.Browser().Do("POST", "/v1/auth/login", fields{"email": address, "password": password}); status == 200 {
				back.Store(address, true)
			} else if status != 401 {
				t.Errorf("%s signs in: %d", address, status)
			}
		})
	}
	wg.Go(func() { // others hear something from those who leave
		svc := p.svc
		for n := 1; n <= 100 && ctx.Err() == nil; n++ {
			from, to := leaving[fmt.Sprintf("leaving%d@b.test", n)], uuid.MustParse(friendIDs[n%4])
			if err := db.Again(ctx, func() error {
				return db.InTx(ctx, p.Pool, func(tx db.Tx) error { return svc.Send(ctx, tx, shared(from, to, uuid.New())) })
			}); err != nil && ctx.Err() == nil {
				t.Errorf("sharing: %v", err)
			}
		}
	})
	if s := p.do("privacy.erase"); s != "completed" {
		t.Error(s)
	}
	stop()
	wg.Wait()
	p.erasuresDone()
	staying := 0
	for address, id := range leaving {
		if _, ok := back.Load(address); ok {
			staying++
			if p.Count(`SELECT COUNT(*) FROM users WHERE id = $1 AND deletion_requested_at IS NULL`, id) != 1 {
				t.Errorf("%s signed in and is gone", address)
			}
			continue
		}
		texts := []string{id.String()}
		if _, ok := tried.Load(address); !ok { // or it stands among the attempts of a day when nobody had it
			texts = append(texts, address)
		}
		for _, text := range texts {
			if where := p.everywhere(text); len(where) != 0 {
				t.Errorf("%s still stands in %v", text, where)
			}
		}
	}
	if n := p.Count(`SELECT COUNT(*) FROM users`); n != len(friends)+staying {
		t.Errorf("%d accounts are left, want %d friends and %d who came back", n, len(friends), staying)
	}
	for i, id := range friendIDs {
		if n := p.Count(`SELECT COUNT(*) FROM bookmarks WHERE user_id = $1`, id); n != int(marked[i].Load()) {
			t.Errorf("a friend set %d bookmarks and has %d", marked[i].Load(), n)
		}
	}
	if n := p.Count(`SELECT COUNT(*) FROM notifications WHERE recipient_user_id = $1`, friendIDs[0]); n < 100 {
		t.Errorf("a friend has %d notifications left of 100", n)
	}
	t.Logf("%d came back in time", staying)
}

func TestACopyOfTenThousandBookmarks(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	p.Exec(`INSERT INTO bookmarks (user_id, surah_id, ayah_number, note_md, created_at)
		SELECT u.id, 2, 1 + n % 286, 'note ' || n || ' ' || repeat('x', 2000), NOW() + n * INTERVAL '1 second' FROM users u, generate_series(1, 10000) n`)
	start := time.Now()
	p.copyOf(b)
	t.Logf("ready after %s", time.Since(start))
	files, _ := unpack(t, b)
	var data struct {
		Bookmarks struct {
			Bookmarks []struct {
				Note string `json:"note_md"`
			} `json:"bookmarks"`
		} `json:"bookmarks"`
	}
	if err := json.Unmarshal([]byte(files["data.json"]), &data); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, m := range data.Bookmarks.Bookmarks {
		seen[m.Note] = true
	}
	if len(seen) != 10000 {
		t.Errorf("%d different notes", len(seen))
	}
	b.Send(202, "POST", deletion, fields{"current_password": password})
	p.later(31 * aDay)
	start = time.Now()
	p.do("privacy.erase")
	t.Logf("erased after %s", time.Since(start))
	if p.Count(`SELECT COUNT(*) FROM bookmarks`) != 0 {
		t.Error("some are left")
	}
}

// What is written while a copy is made is in it as a whole or not at all.
func TestACopyIsOfOneMoment(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	var wg sync.WaitGroup
	begun := make(chan struct{})
	wg.Go(func() {
		for n := 0; ctx.Err() == nil; n++ { // a category and its bookmark, always both
			_, _ = p.Pool.Exec(ctx, `WITH u AS (SELECT id FROM users),
				c AS (INSERT INTO bookmark_categories (user_id, name) SELECT id, 'c' || $1::TEXT FROM u)
				INSERT INTO bookmarks (user_id, surah_id, ayah_number, note_md) SELECT id, 2, 1, 'b' FROM u`, fmt.Sprint(n))
			if n == 0 {
				close(begun)
			}
		}
	})
	<-begun
	p.copyOf(b)
	stop()
	wg.Wait()
	files, _ := unpack(t, b)
	var data struct {
		Bookmarks struct{ Bookmarks, Categories []any } `json:"bookmarks"`
	}
	if err := json.Unmarshal([]byte(files["data.json"]), &data); err != nil {
		t.Fatal(err)
	}
	if m, c := len(data.Bookmarks.Bookmarks), len(data.Bookmarks.Categories); m != c || m == 0 {
		t.Errorf("%d bookmarks and %d categories, and there was never a moment like that", m, c)
	}
}

// What was kept long enough goes, and what was not stays (internal/personal/terms.go).
func TestCleaningEachDay(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	p.StopWorker()
	id := myID(b)
	p.Exec(`DELETE FROM login_attempts`)
	p.Exec(`INSERT INTO login_attempts (email, succeeded, created_at) SELECT 'of' || d || '@b.test', FALSE, NOW() - make_interval(days => d) FROM unnest(ARRAY[1, 29, 31]) d`)
	p.Exec(`INSERT INTO login_attempts (email, succeeded, created_at) SELECT 'many@b.test', FALSE, NOW() - INTERVAL '40 days' FROM generate_series(1, 2500)`)
	p.Exec(`DELETE FROM refresh_sessions`)
	p.Exec(`INSERT INTO refresh_sessions (user_id, token_hash, family_id, expires_at, revoked_at)
		SELECT $1::UUID, x.name, gen_random_uuid(), NOW() + x.ends, NOW() - x.ended FROM (VALUES
			('open', INTERVAL '1 day', NULL::INTERVAL), ('expired', INTERVAL '-1 minute', NULL),
			('ended lately', INTERVAL '10 days', INTERVAL '6 days'), ('ended long ago', INTERVAL '10 days', INTERVAL '8 days')) x (name, ends, ended)`, id)
	for _, table := range []string{"email_verification_tokens", "password_reset_tokens"} {
		p.Exec(`DELETE FROM ` + table)
		p.Exec(`INSERT INTO `+table+` (user_id, token_hash, expires_at) VALUES ($1, 'good', NOW() + INTERVAL '1 hour'), ($1, 'old', NOW() - INTERVAL '1 minute')`, id)
	}
	p.Exec(`INSERT INTO data_exports (user_id, state, requested_at) SELECT $1, 'expired', NOW() - make_interval(days => d) FROM unnest(ARRAY[29, 31]) d`, id)
	p.Exec(`INSERT INTO email_changes (user_id, new_email, new_token_hash, expires_at) VALUES ($1, 'late@b.test', 'x', NOW() - INTERVAL '1 minute')`, id)
	p.StartWorker()
	if s := p.do("privacy.clean"); s != "completed" {
		t.Error(s)
	}
	for query, want := range map[string]string{
		`SELECT email::TEXT FROM login_attempts ORDER BY 1`:           "[[of1@b.test] [of29@b.test]]",
		`SELECT token_hash FROM refresh_sessions ORDER BY 1`:          "[[ended lately] [open]]",
		`SELECT token_hash FROM email_verification_tokens ORDER BY 1`: "[[good]]",
		`SELECT token_hash FROM password_reset_tokens ORDER BY 1`:     "[[good]]",
		`SELECT new_email::TEXT FROM email_changes`:                   "[]",
		`SELECT COUNT(*)::TEXT FROM data_exports`:                     "[[1]]",
	} {
		if left := fmt.Sprint(p.Rows(query)); left != want {
			t.Errorf("%s: %s, want %s", query, left, want)
		}
	}
}

// S30, and the brief: again without the password, and not for ever.
func TestAChangeOfAddressIsSentAgain(t *testing.T) {
	p := startPlace(t)
	b := p.SignUp("amina@b.test", password)
	const again = "/v1/auth/resend-email-change"
	b.Refused(404, "no_email_change", "POST", again, nil)
	b.Send(202, "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": "new@b.test"})
	oldOne, newOne := p.Mail.Token(t, "amina@b.test"), p.Mail.Token(t, "new@b.test")
	b.Send(202, "POST", again, nil)
	oldTwo, newTwo := p.Mail.Token(t, "amina@b.test"), p.Mail.Token(t, "new@b.test")
	for _, dead := range []string{oldOne, newOne} {
		b.Refused(400, "invalid_token", "POST", "/v1/auth/confirm-email-change", fields{"token": dead})
	}
	b.Send(200, "POST", "/v1/auth/confirm-email-change", fields{"token": oldTwo})
	_ = newTwo
	b.Send(202, "POST", again, nil) // only to the side that is missing
	p.Mail.None(t, "amina@b.test")
	newThree := p.Mail.Token(t, "new@b.test")
	for range 3 {
		b.Send(202, "POST", again, nil)
		newThree = p.Mail.Token(t, "new@b.test")
	}
	b.Refused(429, "rate_limited", "POST", again, nil)
	b.Send(200, "POST", "/v1/auth/confirm-email-change", fields{"token": newThree})
	if b.Send(200, "GET", "/v1/me", nil)["email"] != "new@b.test" {
		t.Error("the address did not change")
	}
	b.Refused(404, "no_email_change", "POST", again, nil)
	p.Browser().Send(401, "POST", again, nil)
}
