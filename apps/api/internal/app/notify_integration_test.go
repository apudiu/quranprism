//go:build integration

package app_test

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/modules/notify"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage/storagetest"
)

const inbox = "/v1/me/notifications"

// post sends as another module would.
type post struct {
	t   *testing.T
	a   *apptest.App
	svc *notify.Service
}

// startPost has a worker, unless it is stopped.
func startPost(t *testing.T, options ...fx.Option) (*apptest.App, post) {
	t.Helper()
	a := apptest.Start(t, options...)
	p := post{t: t, a: a}
	a.Process(fx.Populate(&p.svc))
	a.StartWorker()
	return a, p
}

func (p post) try(e notify.Event) error {
	return db.InTx(p.t.Context(), p.a.Pool, func(tx db.Tx) error { return p.svc.Send(p.t.Context(), tx, e) })
}

func (p post) send(e notify.Event) {
	p.t.Helper()
	if err := p.try(e); err != nil {
		p.t.Fatal(err)
	}
}

func shared(from, to, playlist uuid.UUID) notify.Event {
	return notify.Event{Type: notify.PlaylistSharedToYou, Recipient: to, Actor: &from, EntityType: "playlist", EntityID: playlist}
}

func withdrawn(to, playlist uuid.UUID) notify.Event {
	return notify.Event{Type: notify.PlaylistReciterUnavailable, Recipient: to, EntityType: "playlist", EntityID: playlist, Data: notify.NotificationData{Reciter: "somebody"}}
}

// join makes an account with a name and says its id.
func join(a *apptest.App, address, name string) (*apptest.Browser, uuid.UUID) {
	b := a.SignUp(address, password)
	b.Send(200, "PATCH", "/v1/me", fields{"name": name})
	return b, uuid.MustParse(b.Send(200, "GET", "/v1/me", nil)["id"].(string))
}

// emailsDone waits until no job for an email is left, so that a mail which is not there will not come.
func (p post) emailsDone() {
	p.t.Helper()
	eventually(p.t, "the emails are done", func() bool {
		return p.a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'notify.email' AND state NOT IN ('completed', 'discarded', 'cancelled')`) == 0
	})
}

func lines(b *apptest.Browser, query string) []fields {
	var out []fields
	for _, item := range b.Send(200, "GET", inbox+query, nil)["items"].([]any) {
		out = append(out, item.(fields))
	}
	return out
}

func unread(b *apptest.Browser) int {
	return int(b.Send(200, "GET", inbox+"/unread-count", nil)["unread"].(float64))
}

func names(line fields) string {
	var out []string
	for _, a := range line["actors"].([]any) {
		out = append(out, fmt.Sprint(a.(fields)["name"]))
	}
	return strings.Join(out, " ")
}

// The acceptance of notifications.md, one after the other.
func TestNotifications(t *testing.T) {
	a, p := startPost(t)
	bob, bobID := join(a, "bob@b.test", "Bob")
	carol, carolID := join(a, "carol@b.test", "Carol")
	_, alice := join(a, "alice@b.test", "Alice")
	first, second := uuid.New(), uuid.New()

	p.send(shared(alice, bobID, first))
	mail := a.Mail.Next(t, "bob@b.test")
	if !strings.Contains(mail.Subject, "Alice") || !strings.Contains(mail.Text, "/en/playlists/"+first.String()) {
		t.Errorf("%+v", mail)
	}
	got := lines(bob, "")
	if len(got) != 1 || unread(bob) != 1 {
		t.Fatalf("%v", got)
	}
	l := got[0]
	if l["type"] != "playlist_shared_to_you" || l["entity_type"] != "playlist" || l["entity_id"] != first.String() ||
		names(l) != "Alice" || l["actor_count"] != 1.0 || l["seen_at"] != nil || l["read_at"] != nil {
		t.Errorf("%v", l)
	}
	// Of the other person only the name goes out.
	if s := fmt.Sprint(l); strings.Contains(s, alice.String()) || strings.Contains(s, "alice@") {
		t.Errorf("%s", s)
	}

	// Opening the bell: seen and still unread (NOT-5).
	upTo := func(l fields) fields { return fields{"up_to": l["updated_at"]} }
	bob.Send(204, "POST", inbox+"/mark-all-seen", upTo(l))
	if l := lines(bob, "")[0]; l["seen_at"] == nil || l["read_at"] != nil || unread(bob) != 1 {
		t.Errorf("after opening the bell: %v", l)
	}
	p.send(shared(carolID, bobID, second)) // after the bell was opened
	bob.Send(204, "POST", inbox+"/mark-all-seen", upTo(l))
	if l := lines(bob, "")[0]; names(l) != "Carol" || l["seen_at"] != nil {
		t.Errorf("seen, and never shown: %v", l)
	}
	a.Exec(`DELETE FROM notifications WHERE entity_id = $1`, second)
	path := inbox + "/" + l["id"].(string) + "/read"
	bob.Send(204, "POST", path, nil)
	read := lines(bob, "")[0]["read_at"]
	bob.Send(204, "POST", path, nil)
	if l := lines(bob, "")[0]; read == nil || l["read_at"] != read || unread(bob) != 0 {
		t.Errorf("read twice: %v, then %v", read, l)
	}

	// Shared again: the same line, on top, unread, unseen and with one actor.
	p.send(withdrawn(bobID, second))
	p.send(shared(alice, bobID, first))
	got = lines(bob, "")
	if len(got) != 2 || got[0]["id"] != l["id"] || got[0]["read_at"] != nil || got[0]["seen_at"] != nil || got[0]["actor_count"] != 1.0 ||
		got[0]["created_at"] != l["created_at"] || got[0]["updated_at"] == l["updated_at"] {
		t.Errorf("%v", got)
	}
	if s := got[1]; len(s["actors"].([]any)) != 0 || s["actor_count"] != 1.0 || fmt.Sprint(s["data"]) != "map[reciter:somebody]" {
		t.Errorf("from the system: %v", s)
	}
	// What the last event carries is what stands there.
	again := withdrawn(bobID, second)
	again.Data.Reciter = "another"
	p.send(again)
	if s := lines(bob, "")[0]; fmt.Sprint(s["data"]) != "map[reciter:another]" {
		t.Errorf("old data: %v", s)
	}
	// Carol has her own, and Bob's does not change.
	before := fmt.Sprint(lines(bob, ""))
	p.send(shared(alice, carolID, first))
	if len(lines(carol, "")) != 1 || fmt.Sprint(lines(bob, "")) != before {
		t.Error("Carol and Bob are not kept apart")
	}

	// All at once, but not what came after the page was read (NOT-9).
	top := lines(bob, "")[0]
	p.send(shared(carolID, bobID, uuid.New()))
	bob.Send(204, "POST", inbox+"/mark-all-read", upTo(top))
	if left := lines(bob, "?filter=unread"); len(left) != 1 || names(left[0]) != "Carol" || left[0]["seen_at"] != nil || unread(bob) != 1 {
		t.Errorf("unread after marking all: %v", left)
	}
	if unread(carol) != 1 {
		t.Error("Bob has read what Carol got")
	}
	bob.Refused(422, "validation_failed", "POST", inbox+"/mark-all-read", fields{})
	bob.Refused(422, "validation_failed", "GET", inbox+"?filter=read", nil)
}

func TestNotificationsOfSomebodyElse(t *testing.T) {
	a, p := startPost(t)
	bob, bobID := join(a, "bob@b.test", "Bob")
	eve, eveID := join(a, "eve@b.test", "Eve")
	_, alice := join(a, "alice@b.test", "Alice")
	p.send(shared(alice, bobID, uuid.New()))
	p.send(shared(alice, bobID, uuid.New()))
	page := bob.Send(200, "GET", inbox+"?limit=1", nil)
	line := page["items"].([]any)[0].(fields)

	if len(lines(eve, "")) != 0 || unread(eve) != 0 || len(lines(eve, "?cursor="+page["next_cursor"].(string))) != 0 {
		t.Error("Eve reads what Bob got")
	}
	eve.Refused(404, "notification_not_found", "POST", inbox+"/"+line["id"].(string)+"/read", nil)
	eve.Refused(404, "notification_not_found", "POST", inbox+"/"+uuid.NewString()+"/read", nil)
	for _, all := range []string{"/mark-all-read", "/mark-all-seen"} {
		eve.Send(204, "POST", inbox+all, fields{"up_to": time.Now().Add(time.Hour)})
	}
	eve.Send(204, "PUT", "/v1/me/notification-preferences/playlist_shared_to_you", fields{"email": false})
	for _, l := range lines(bob, "") {
		if l["read_at"] != nil || l["seen_at"] != nil {
			t.Errorf("Eve has changed %v", l)
		}
	}
	// What Eve gets meanwhile is nothing newer for Bob.
	p.send(shared(alice, eveID, uuid.New()))
	if next := bob.Send(200, "GET", inbox+"?limit=1&cursor="+page["next_cursor"].(string), nil); next["newer"] != false {
		t.Errorf("%v", next)
	}
	if unread(bob) != 2 || fmt.Sprint(bob.Send(200, "GET", "/v1/me/notification-preferences", nil)["items"].([]any)[0]) != "map[email:true type:playlist_shared_to_you]" {
		t.Error("Eve has changed something of Bob's")
	}
	for _, path := range []string{inbox, inbox + "/unread-count", "/v1/me/notification-preferences"} {
		a.Browser().Refused(401, "unauthorized", "GET", path, nil)
		if bob.Send(200, "GET", path, nil); bob.Header.Get("Cache-Control") != "private, no-store" {
			t.Errorf("a cache may keep %s", path)
		}
	}
	a.Exec(`UPDATE users SET is_disabled = TRUE WHERE id = $1`, bobID)
	bob.Refused(403, "account_disabled", "POST", inbox+"/"+line["id"].(string)+"/read", nil)
	bob.Refused(403, "account_disabled", "PUT", "/v1/me/notification-preferences/playlist_shared_to_you", fields{"email": false})
}

func TestWhatIsNotSent(t *testing.T) {
	a, p := startPost(t)
	bob, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	p.send(shared(bobID, bobID, uuid.New())) // to oneself
	p.send(shared(alice, uuid.New(), uuid.New()))
	if p.try(notify.Event{Recipient: bobID}) == nil {
		t.Error("an event without a type was sent")
	}
	// It is part of the caller's transaction.
	no := errors.New("no")
	err := db.InTx(t.Context(), a.Pool, func(tx db.Tx) error {
		if err := p.svc.Send(t.Context(), tx, shared(alice, bobID, uuid.New())); err != nil {
			t.Fatal(err)
		}
		return no
	})
	if !errors.Is(err, no) {
		t.Fatal(err)
	}
	if n := a.Count(`SELECT COUNT(*) FROM notifications`) + a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'notify.email'`); n != 0 || len(lines(bob, "")) != 0 {
		t.Errorf("%d rows and jobs", n)
	}
	a.Mail.None(t, "bob@b.test")
}

// NOT-4 with fifty people at once on one key: one row, everybody counted once, the last five kept.
func TestCoalescingUnderManyAtOnce(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	bob, bobID := join(a, "bob@b.test", "Bob")
	a.Exec(`INSERT INTO users (email, name, password_hash) SELECT 'p' || n || '@b.test', 'P' || n, 'x' FROM generate_series(1, 50) n`)
	people := a.Rows(`SELECT id::TEXT FROM users WHERE name LIKE 'P%'`)
	playlist := uuid.New()
	everybody := func() {
		var all sync.WaitGroup
		for _, r := range people {
			all.Go(func() {
				if err := p.try(shared(uuid.MustParse(r[0]), bobID, playlist)); err != nil {
					t.Error(err)
				}
			})
		}
		all.Wait()
	}
	everybody()
	got := lines(bob, "")
	if len(got) != 1 || got[0]["actor_count"] != 50.0 || len(got[0]["actors"].([]any)) != 5 || unread(bob) != 1 {
		t.Fatalf("%v", got)
	}

	// The five that are kept act again: they move to the front and are not counted again.
	last := strings.Fields(names(got[0]))
	id := map[string]uuid.UUID{}
	for _, r := range a.Rows(`SELECT name, id::TEXT FROM users`) {
		id[r[0]] = uuid.MustParse(r[1])
	}
	for _, name := range last {
		p.send(shared(id[name], bobID, playlist))
	}
	want := last[4] + " " + last[3] + " " + last[2] + " " + last[1] + " " + last[0]
	if l := lines(bob, "")[0]; l["actor_count"] != 50.0 || names(l) != want {
		t.Errorf("%v, want %s", l, want)
	}
	// And one person fifty times at once is one person.
	other := uuid.New()
	var all sync.WaitGroup
	for range 50 {
		all.Go(func() {
			if err := p.try(shared(id["P1"], bobID, other)); err != nil {
				t.Error(err)
			}
		})
	}
	all.Wait()
	if l := lines(bob, "")[0]; l["entity_id"] != other.String() || l["actor_count"] != 1.0 || names(l) != "P1" {
		t.Errorf("%v", l)
	}
}

// Lines move to the top while somebody pages. The paging ends, shows none twice, says that
// something moved, and with a second look at the beginning nothing is missing.
func TestPagingWhileLinesMove(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	bob, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	playlists := make([]uuid.UUID, 60)
	for i := range playlists {
		playlists[i] = uuid.New()
		p.send(shared(alice, bobID, playlists[i]))
	}
	a.Exec(`UPDATE notifications SET updated_at = date_trunc('second', updated_at)`) // many at the same time

	seen, everything := map[string]bool{}, map[string]bool{}
	query, pages, newer := "?limit=7", 0, false
	for pages < 100 {
		page := bob.Send(200, "GET", inbox+query, nil)
		if page["newer"] != (pages > 0) {
			t.Errorf("page %d says newer: %v", pages, page["newer"])
		}
		newer = page["newer"].(bool)
		for _, id := range ids(page) {
			if seen[id] {
				t.Errorf("%s twice", id)
			}
			seen[id], everything[id] = true, true
		}
		pages++
		next, more := page["next_cursor"].(string)
		if !more {
			break
		}
		query = "?limit=7&cursor=" + url.QueryEscape(next)
		for i := range 3 { // some that were shown, some that were not
			p.send(shared(alice, bobID, playlists[(pages*17+i*23)%60]))
		}
		p.send(shared(alice, bobID, uuid.New()))
	}
	if pages > 9 || !newer {
		t.Errorf("%d pages, newer: %v", pages, newer)
	}
	for _, l := range lines(bob, "?limit=100") {
		everything[l["id"].(string)] = true
	}
	if n := a.Count(`SELECT COUNT(*) FROM notifications`); len(everything) != n {
		t.Errorf("%d of %d were ever shown", len(everything), n)
	}

	// Marking as read while paging through the unread ones leaves none out either.
	query, left := "?filter=unread&limit=10", map[string]bool{}
	for {
		page := bob.Send(200, "GET", inbox+query, nil)
		for _, id := range ids(page) {
			left[id] = true
			bob.Send(204, "POST", inbox+"/"+id+"/read", nil)
		}
		next, more := page["next_cursor"].(string)
		if !more {
			break
		}
		query = "?filter=unread&limit=10&cursor=" + url.QueryEscape(next)
	}
	if len(left) != len(everything) || unread(bob) != 0 {
		t.Errorf("%d of %d, %d unread", len(left), len(everything), unread(bob))
	}
}

// A line that changes always moves up, even when the clock stood still or was set back.
func TestAChangeIsAlwaysLater(t *testing.T) {
	a, p := startPost(t)
	_, bobID := join(a, "bob@b.test", "Bob")
	playlist := uuid.New()
	p.send(withdrawn(bobID, playlist))
	a.Exec(`UPDATE notifications SET updated_at = NOW() + INTERVAL '1 hour'`)
	p.send(withdrawn(bobID, playlist))
	if a.Count(`SELECT COUNT(*) FROM notifications WHERE updated_at > NOW() + INTERVAL '59 minutes'`) != 1 {
		t.Error("it moved down")
	}
}

// Names are looked up when they are read: somebody gone or disabled has none, and stays counted.
func TestAnActorWhoIsGone(t *testing.T) {
	a, p := startPost(t)
	bob, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	_, carol := join(a, "carol@b.test", "Carol")
	playlist := uuid.New()
	p.send(shared(alice, bobID, playlist))
	p.send(shared(carol, bobID, playlist))
	a.Exec(`UPDATE users SET name = 'Karla' WHERE id = $1`, carol)
	if l := lines(bob, "")[0]; names(l) != "Karla Alice" {
		t.Errorf("%v", l)
	}
	a.Exec(`UPDATE users SET is_disabled = TRUE WHERE id = $1`, carol)
	if l := lines(bob, "")[0]; names(l) != "<nil> Alice" {
		t.Errorf("disabled: %v", l)
	}
	all := everythingPersonal(a)
	if err := db.InTx(t.Context(), a.Pool, func(tx db.Tx) error { return all.Erase(t.Context(), tx, alice) }); err != nil {
		t.Fatal(err)
	}
	if l := lines(bob, "")[0]; names(l) != "<nil> <nil>" || l["actor_count"] != 2.0 || l["read_at"] != nil {
		t.Errorf("gone: %v", l)
	}
	if n := len(traces(a, alice.String())); n != 0 {
		t.Errorf("the id still stands in %v", traces(a, alice.String()))
	}
}

// Somebody is erased while something they did is just being written.
func TestErasingWaitsForWhatIsBeingSent(t *testing.T) {
	a, p := startPost(t)
	bob, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	erased := make(chan error, 1)
	err := db.InTx(t.Context(), a.Pool, func(tx db.Tx) error {
		if err := p.svc.Send(t.Context(), tx, shared(alice, bobID, uuid.New())); err != nil {
			return err
		}
		go func() {
			erased <- db.InTx(context.WithoutCancel(t.Context()), a.Pool, func(tx db.Tx) error {
				return everythingPersonal(a).Erase(context.WithoutCancel(t.Context()), tx, alice)
			})
		}()
		eventually(t, "the erasing waits", func() bool { return a.Count(`SELECT COUNT(*) FROM pg_locks WHERE NOT granted`) > 0 })
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := <-erased; err != nil {
		t.Fatal(err)
	}
	if left := traces(a, alice.String()); len(left) != 0 || names(lines(bob, "")[0]) != "<nil>" {
		t.Errorf("the id still stands in %v", left)
	}
}

// held runs something in a transaction that stays open until commit is called.
func held(t *testing.T, a *apptest.App, fn func(tx db.Tx) error) (commit func()) {
	t.Helper()
	ready, goOn, done := make(chan struct{}), make(chan struct{}), make(chan error, 1)
	ctx := context.WithoutCancel(t.Context())
	go func() {
		done <- db.InTx(ctx, a.Pool, func(tx db.Tx) error {
			err := fn(tx)
			close(ready)
			<-goOn
			return err
		})
	}()
	<-ready
	return func() {
		t.Helper()
		close(goOn)
		if err := <-done; err != nil {
			t.Error(err)
		}
	}
}

// later does something beside the test, and waits until it is done or stands before a lock.
func later(t *testing.T, a *apptest.App, fn func() error) (wait func() error) {
	t.Helper()
	done := make(chan error, 1)
	over := atomic.Bool{}
	go func() { err := fn(); over.Store(true); done <- err }()
	eventually(t, "it is done or waits", func() bool {
		return over.Load() || a.Count(`SELECT COUNT(*) FROM pg_locks WHERE NOT granted`) > 0
	})
	return func() error { return <-done }
}

// NOT-9 under senders that overlap: what commits last is never older than what was already
// there to be seen, so "all up to here" marks nothing that nobody has shown.
func TestNothingIsReadThatWasNeverShown(t *testing.T) {
	for name, changed := range map[string]bool{"a new line": false, "a line that changes again": true} {
		a, p := startPost(t)
		bob, bobID := join(a, "bob@b.test", "Bob")
		_, alice := join(a, "alice@b.test", "Alice")
		_, carol := join(a, "carol@b.test", "Carol")
		slowly := uuid.New()
		p.send(shared(alice, bobID, uuid.New()))
		p.send(shared(alice, bobID, uuid.New()))
		if changed {
			p.send(shared(carol, bobID, slowly))
		}
		bob.Send(204, "POST", inbox+"/mark-all-read", fields{"up_to": lines(bob, "")[0]["updated_at"]})

		commit := held(t, a, func(tx db.Tx) error { return p.svc.Send(t.Context(), tx, shared(alice, bobID, slowly)) })
		quick := later(t, a, func() error { return p.try(shared(carol, bobID, uuid.New())) })
		page := bob.Send(200, "GET", inbox+"?limit=1", nil)
		shown := page["items"].([]any)[0].(fields)
		commit()
		if err := quick(); err != nil {
			t.Fatal(err)
		}
		if next := bob.Send(200, "GET", inbox+"?limit=1&cursor="+page["next_cursor"].(string), nil); next["newer"] != true {
			t.Errorf("%s came, and no page says so", name)
		}
		for _, all := range []string{"/mark-all-read", "/mark-all-seen"} {
			bob.Send(204, "POST", inbox+all, fields{"up_to": shown["updated_at"]})
		}
		for _, l := range lines(bob, "") {
			if l["entity_id"] == slowly.String() && (l["read_at"] != nil || l["seen_at"] != nil) {
				t.Errorf("%s is read and was never shown: %v", name, l)
			}
		}
	}
}

// Marking waits for a line that is just changing, and then leaves it alone.
func TestMarkingBesideAChange(t *testing.T) {
	a, p := startPost(t)
	bob, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	playlist := uuid.New()
	p.send(shared(alice, bobID, playlist))
	shown := lines(bob, "")[0]
	commit := held(t, a, func(tx db.Tx) error { return p.svc.Send(t.Context(), tx, shared(alice, bobID, playlist)) })
	marking := later(t, a, func() error {
		bob.Send(204, "POST", inbox+"/mark-all-read", fields{"up_to": shown["updated_at"]})
		return nil
	})
	commit()
	if err := marking(); err != nil {
		t.Fatal(err)
	}
	if unread(bob) != 1 {
		t.Error("the change is read and was never shown")
	}
}

// Somebody is erased while others write about them. Whoever comes later finds nobody, and
// goes on with what else there was to do.
func TestSendingWhileSomebodyIsErased(t *testing.T) {
	for _, gone := range []string{"Bob", "Alice"} {
		a, p := startPost(t)
		bob, bobID := join(a, "bob@b.test", "Bob")
		_, alice := join(a, "alice@b.test", "Alice")
		_, carol := join(a, "carol@b.test", "Carol")
		playlist := uuid.New()
		// Alice is among the five of the line, and not the last: the erasing changes that row too.
		p.send(shared(alice, bobID, playlist))
		p.send(shared(carol, bobID, playlist))
		id := map[string]uuid.UUID{"Bob": bobID, "Alice": alice}[gone]
		all := everythingPersonal(a)
		goOn := make(chan struct{})
		erased := make(chan error, 1)
		locked := make(chan struct{})
		go func() {
			ctx := context.WithoutCancel(t.Context())
			erased <- db.InTx(ctx, a.Pool, func(tx db.Tx) error {
				if _, err := tx.LockUserToErase(ctx, id); err != nil {
					return err
				}
				close(locked)
				<-goOn
				return all.Erase(ctx, tx, id)
			})
		}()
		<-locked
		sending := later(t, a, func() error {
			ctx := context.WithoutCancel(t.Context())
			return db.InTx(ctx, a.Pool, func(tx db.Tx) error {
				if err := p.svc.Send(ctx, tx, shared(alice, bobID, playlist)); err != nil {
					return err
				}
				_, err := tx.Pgx.Exec(ctx, `UPDATE users SET name = 'It went on' WHERE id = $1`, carol)
				return err
			})
		})
		var choosing func() error
		status := 0
		if gone == "Bob" {
			choosing = later(t, a, func() error { status, _ = bob.Do("PUT", sharedEmails, fields{"email": false}); return nil })
		}
		close(goOn)
		if err := <-erased; err != nil {
			t.Errorf("erasing %s: %v", gone, err)
		}
		if err := sending(); err != nil {
			t.Errorf("sending while %s is erased: %v", gone, err)
		}
		if a.Count(`SELECT COUNT(*) FROM users WHERE name = 'It went on'`) != 1 {
			t.Errorf("%s is gone, and the sender's own work with them", gone)
		}
		if choosing != nil {
			if err := choosing(); err != nil || status != 401 {
				t.Errorf("choosing emails after the account is gone: %d, %v", status, err)
			}
		}
		if left := traces(a, id.String()); len(left) != 0 {
			t.Errorf("%s still stands in %v", gone, left)
		}
	}
}

// The worker holds the turn of an hour and the erasing deletes it: both begin with the person.
func TestErasingBesideTheEmailWorker(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	_, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	p.send(shared(alice, bobID, uuid.New()))
	a.Exec(`INSERT INTO notification_emails (user_id, type, job_id, claimed_at, sent_at) VALUES ($1, 'playlist_shared_to_you', -1, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '2 hours')`, bobID)
	all := everythingPersonal(a)
	err := db.InTx(t.Context(), a.Pool, func(tx db.Tx) error {
		if _, err := tx.LockUserToErase(t.Context(), bobID); err != nil {
			return err
		}
		a.StartWorker()
		eventually(t, "the worker waits", func() bool { return a.Count(`SELECT COUNT(*) FROM pg_locks WHERE NOT granted`) > 0 })
		return all.Erase(t.Context(), tx, bobID)
	})
	if err != nil {
		t.Errorf("the erasing lost: %v", err)
	}
	p.emailsDone()
	a.Mail.None(t, "bob@b.test")
	if n := a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'notify.email' AND attempt > 1`); n != 0 {
		t.Error("the worker lost")
	}
}

// Two that wait for each other: PostgreSQL ends one of them, and it is run again.
func TestTwoThatWaitForEachOther(t *testing.T) {
	a, _ := startPost(t)
	_, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	var both sync.WaitGroup
	both.Add(2)
	runs := atomic.Int32{}
	cross := func(first, second uuid.UUID) error {
		meet := sync.OnceFunc(func() { both.Done(); both.Wait() })
		return db.Again(t.Context(), func() error {
			runs.Add(1)
			return db.InTx(t.Context(), a.Pool, func(tx db.Tx) error {
				if _, err := tx.LockUser(t.Context(), first); err != nil {
					return err
				}
				meet()
				_, err := tx.LockUser(t.Context(), second)
				return err
			})
		})
	}
	other := make(chan error, 1)
	go func() { other <- cross(alice, bobID) }()
	if err := errors.Join(cross(bobID, alice), <-other); err != nil {
		t.Error(err)
	}
	if runs.Load() != 3 {
		t.Errorf("%d runs, want 3", runs.Load())
	}
	no := errors.New("no")
	runs.Store(0)
	if err := db.Again(t.Context(), func() error { runs.Add(1); return no }); !errors.Is(err, no) || runs.Load() != 1 {
		t.Errorf("another error: %v after %d runs", err, runs.Load())
	}
}

const sharedEmails = "/v1/me/notification-preferences/playlist_shared_to_you"

// NOT-13: ten playlists, ten lines, one email, whatever the number of workers.
func TestOneEmailAnHour(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	bob, bobID := join(a, "bob@b.test", "Bob")
	_, aliceID := join(a, "alice@b.test", "Alice")
	round := func(n int) {
		t.Helper()
		for range n {
			p.send(shared(aliceID, bobID, uuid.New()))
		}
	}
	round(30)
	for range 3 {
		a.Process(queue.Worker)
	}
	p.emailsDone()
	a.Mail.Next(t, "bob@b.test")
	a.Mail.None(t, "bob@b.test")
	if len(lines(bob, "?limit=100")) != 30 {
		t.Error("the inbox does not have all")
	}
	// Another type has an hour of its own, and so has another person.
	p.send(withdrawn(bobID, uuid.New()))
	if m := a.Mail.Next(t, "bob@b.test"); strings.Contains(m.Subject, "Alice") {
		t.Errorf("%s", m.Subject)
	}
	p.send(shared(bobID, aliceID, uuid.New()))
	a.Mail.Next(t, "alice@b.test")

	a.Exec(`UPDATE notification_emails SET sent_at = sent_at - INTERVAL '59 minutes'`)
	round(3)
	p.emailsDone()
	a.Mail.None(t, "bob@b.test")
	a.Exec(`UPDATE notification_emails SET sent_at = sent_at - INTERVAL '2 minutes'`)
	round(20)
	p.emailsDone()
	a.Mail.Next(t, "bob@b.test")
	a.Mail.None(t, "bob@b.test")
}

// flaky is a mail server that refuses the first mails.
type flaky struct {
	mailer.Mailer
	refuse atomic.Int32
	tries  atomic.Int32
	ids    sync.Map
	then   func() // what happens before the answer to a refused mail
}

func (f *flaky) Send(ctx context.Context, m mailer.Mail) error {
	f.tries.Add(1)
	f.ids.Store(m.ID, true)
	if f.refuse.Add(-1) >= 0 {
		if f.then != nil {
			f.then()
		}
		return errors.New("451 try again later")
	}
	return f.Mailer.Send(ctx, m)
}

func (f *flaky) in() fx.Option {
	return fx.Decorate(func(m mailer.Mailer) mailer.Mailer { f.Mailer = m; return f })
}

// An email that was refused is tried again by the same job, and nobody else sends meanwhile.
func TestAnEmailThatFailed(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	_, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	server := &flaky{}
	server.refuse.Store(2)
	a.Process(queue.Worker, server.in())
	p.send(shared(alice, bobID, uuid.New()))
	eventually(t, "it was refused", func() bool { return server.tries.Load() == 1 })
	for range 5 {
		p.send(shared(alice, bobID, uuid.New()))
	}
	p.emailsDone()
	a.Mail.Next(t, "bob@b.test")
	a.Mail.None(t, "bob@b.test")
	one := 0
	server.ids.Range(func(id, _ any) bool { one++; return id != "" })
	if server.tries.Load() != 3 || one != 1 {
		t.Errorf("%d tries of %d mails", server.tries.Load(), one)
	}
}

// A mail was refused, and before the second try there is no reason left to send it. The job is
// over, and does not keep the hour for itself.
func TestAJobThatEndsWithoutSending(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	_, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	server := &flaky{}
	a.Process(queue.Worker, server.in())
	for name, change := range map[string][2]string{
		"read":            {`UPDATE notifications SET read_at = NOW()`, `SELECT 1`},
		"switched off":    {`INSERT INTO notification_preferences (user_id, type, email) SELECT id, 'playlist_shared_to_you', FALSE FROM users`, `DELETE FROM notification_preferences`},
		"sender disabled": {`UPDATE users SET is_disabled = TRUE WHERE name = 'Alice'`, `UPDATE users SET is_disabled = FALSE`},
		"line deleted":    {`DELETE FROM notifications`, `SELECT 1`},
	} {
		a.Exec(`DELETE FROM notification_emails`)
		server.then = func() { a.Exec(change[0]) }
		server.refuse.Store(1)
		p.send(shared(alice, bobID, uuid.New()))
		p.emailsDone()
		a.Mail.None(t, "bob@b.test")
		if n := a.Count(`SELECT COUNT(*) FROM notification_emails`); n != 0 {
			t.Errorf("%s: %d turns are still held", name, n)
		}
		a.Exec(change[1])
		p.send(shared(alice, bobID, uuid.New()))
		a.Mail.Next(t, "bob@b.test")
	}
}

// The hour begins when the mail is out, not when the first try began.
func TestTheHourCountsFromTheSending(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	_, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	server := &flaky{then: func() { a.Exec(`UPDATE notification_emails SET claimed_at = NOW() - INTERVAL '2 hours'`) }}
	server.refuse.Store(1)
	a.Process(queue.Worker, server.in())
	p.send(shared(alice, bobID, uuid.New()))
	a.Mail.Next(t, "bob@b.test")
	p.emailsDone()
	p.send(shared(alice, bobID, uuid.New()))
	p.emailsDone()
	a.Mail.None(t, "bob@b.test")
}

// slow is a mail server that takes its time, and hears when somebody hangs up.
type slow struct {
	mailer.Mailer
	began, goOn chan struct{}
}

func (s *slow) Send(ctx context.Context, m mailer.Mail) error {
	close(s.began)
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-s.goOn:
		return s.Mailer.Send(ctx, m)
	}
}

// A worker that is stopped does not cut off a mail: nobody could say whether it went out.
func TestStoppingLetsAMailGoOut(t *testing.T) {
	server := &slow{began: make(chan struct{}), goOn: make(chan struct{})}
	a, p := startPost(t, fx.Decorate(func(m mailer.Mailer) mailer.Mailer { server.Mailer = m; return server }))
	ids := a.Rows(`INSERT INTO users (email, name, password_hash, email_verified_at) VALUES ('bob@b.test', 'Bob', 'x', NOW()), ('alice@b.test', 'Alice', 'x', NOW()) RETURNING id::TEXT`)
	bobID, alice := uuid.MustParse(ids[0][0]), uuid.MustParse(ids[1][0])
	p.send(shared(alice, bobID, uuid.New()))
	<-server.began
	stopped := make(chan struct{})
	go func() { a.StopWorker(); close(stopped) }() // cancels what runs, at once
	time.Sleep(300 * time.Millisecond)
	close(server.goOn)
	<-stopped
	a.Mail.Next(t, "bob@b.test")
	if n := a.Count(`SELECT COUNT(*) FROM notification_emails WHERE sent_at IS NOT NULL`); n != 1 {
		t.Errorf("%d mails are noted as sent", n)
	}
}

// What gives up lets the next one through at once.
func TestAnEmailThatNeverWentOut(t *testing.T) {
	a, p := startPost(t)
	_, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	a.StopWorker()
	p.send(shared(alice, bobID, uuid.New()))
	a.Exec(`UPDATE river_job SET max_attempts = 1 WHERE kind = 'notify.email'`)
	server := &flaky{}
	server.refuse.Store(1)
	a.Process(queue.Worker, server.in())
	p.emailsDone()
	if n := a.Count(`SELECT COUNT(*) FROM notification_emails`); n != 0 {
		t.Errorf("%d turns are still held", n)
	}
	p.send(shared(alice, bobID, uuid.New()))
	a.Mail.Next(t, "bob@b.test")
}

// A worker that died in the middle: nobody knows whether the mail went out. Rather none than two.
func TestAnEmailThatMayHaveGoneOut(t *testing.T) {
	a, p := startPost(t)
	_, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	held := func(sent string) {
		t.Helper()
		a.StopWorker()
		a.Exec(`DELETE FROM notification_emails`)
		p.send(shared(alice, bobID, uuid.New()))
		a.Exec(`INSERT INTO notification_emails (user_id, type, job_id, claimed_at, sent_at)
			SELECT $1, 'playlist_shared_to_you', MAX(id), NOW() - INTERVAL '2 hours', `+sent+` FROM river_job WHERE kind = 'notify.email'`, bobID)
		a.StartWorker()
		p.emailsDone()
	}
	held(`NOW() - INTERVAL '2 hours'`)
	a.Mail.None(t, "bob@b.test")
	held(`NULL`) // refused before: its own turn still
	a.Mail.Next(t, "bob@b.test")

	// Another job holds the turn and still tries, or never came back.
	for age, comes := range map[string]bool{"2 hours": false, "4 hours": true} {
		a.Exec(`UPDATE notification_emails SET job_id = -1, sent_at = NULL, claimed_at = NOW() - $1::TEXT::INTERVAL`, age)
		p.send(shared(alice, bobID, uuid.New()))
		p.emailsDone()
		if comes {
			a.Mail.Next(t, "bob@b.test")
		}
		a.Mail.None(t, "bob@b.test")
	}
}

// Who gets no email, by the state when it would go out and not when it was queued.
func TestWhoGetsNoEmail(t *testing.T) {
	a, p := startPost(t)
	bob, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	for name, c := range map[string]struct {
		state string
		comes bool
	}{
		"as usual":            {`SELECT $1::UUID`, true},
		"address unconfirmed": {`UPDATE users SET email_verified_at = NULL WHERE id = $1`, false},
		"disabled":            {`UPDATE users SET is_disabled = TRUE WHERE id = $1`, false},
		"being deleted":       {`UPDATE users SET deletion_requested_at = NOW() WHERE id = $1`, false},
		"switched off":        {`INSERT INTO notification_preferences (user_id, type, email) VALUES ($1, 'playlist_shared_to_you', FALSE)`, false},
		"switched on":         {`INSERT INTO notification_preferences (user_id, type, email) VALUES ($1, 'playlist_shared_to_you', TRUE)`, true},
		"another one off":     {`INSERT INTO notification_preferences (user_id, type, email) VALUES ($1, 'public_link_disabled', FALSE)`, true},
		"read by now":         {`UPDATE notifications SET read_at = NOW() WHERE recipient_user_id = $1`, false},
		"sender disabled":     {`UPDATE users SET is_disabled = TRUE WHERE id <> $1`, false},
	} {
		a.Exec(`UPDATE users SET email_verified_at = NOW(), is_disabled = FALSE, deletion_requested_at = NULL`)
		a.Exec(`DELETE FROM notification_emails`)
		a.Exec(`DELETE FROM notification_preferences`)
		a.StopWorker()
		p.send(shared(alice, bobID, uuid.New()))
		a.Exec(c.state, bobID)
		a.StartWorker()
		p.emailsDone()
		t.Log(name)
		if c.comes {
			a.Mail.Next(t, "bob@b.test")
		}
		a.Mail.None(t, "bob@b.test")
	}
	a.Exec(`UPDATE users SET is_disabled = FALSE`)
	if len(lines(bob, "?limit=100")) != 9 {
		t.Error("the inbox has to have all of them")
	}
}

// Nobody can switch off what protects the account (NOT-12 names no such type).
func TestPreferences(t *testing.T) {
	a, _ := startPost(t)
	b, _ := join(a, "bob@b.test", "Bob")
	const path = "/v1/me/notification-preferences"
	show := func() string { return fmt.Sprint(b.Send(200, "GET", path, nil)["items"]) }
	all := "[map[email:%v type:playlist_shared_to_you] map[email:true type:playlist_reciter_unavailable] map[email:true type:public_link_disabled]]"
	if s := show(); s != fmt.Sprintf(all, true) {
		t.Error(s)
	}
	for _, on := range []bool{false, false, true, false} {
		b.Send(204, "PUT", sharedEmails, fields{"email": on})
		if s := show(); s != fmt.Sprintf(all, on) {
			t.Errorf("%v: %s", on, s)
		}
	}
	for _, unknown := range []string{"password_reset", "security", "sign_in", ""} {
		if status, out := b.Do("PUT", path+"/"+unknown, fields{"email": false}); status != 422 && status != 404 {
			t.Errorf("%s: %d %v", unknown, status, out)
		}
	}
	for _, x := range []string{"playlist_reciter_unavailable", "public_link_disabled"} {
		before := show()
		b.Send(204, "PUT", path+"/"+x, fields{"email": false})
		if s := show(); s != strings.Replace(before, "email:true type:"+x, "email:false type:"+x, 1) || s == before {
			t.Errorf("%s off: %s", x, s)
		}
	}
	b.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": "bob@b.test"})
	a.Mail.Token(t, "bob@b.test")
}

// visit is a browser or a mail program that knows nothing but the address.
func visit(t *testing.T, method, address, contentType, body string) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, address, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	answer, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return res, string(answer)
}

const oneClick = "List-Unsubscribe=One-Click"

func form(t *testing.T, method, address string) (*http.Response, string) {
	t.Helper()
	return visit(t, method, address, "application/x-www-form-urlencoded", oneClick)
}

// NOT-14 and RFC 8058.
func TestUnsubscribing(t *testing.T) {
	a, p := startPost(t)
	bob, bobID := join(a, "bob@b.test", "Bob")
	carol, carolID := join(a, "carol@b.test", "Carol")
	_, alice := join(a, "alice@b.test", "Alice")
	off := func() string {
		return fmt.Sprint(a.Rows(`SELECT u.name, p.type FROM notification_preferences p JOIN users u ON u.id = p.user_id WHERE NOT p.email ORDER BY 1, 2`))
	}
	link := func(from string) string {
		_, path, ok := strings.Cut(from, "/v1/")
		if !ok {
			t.Fatalf("no address of ours: %q", from)
		}
		return a.URL + "/v1/" + path
	}

	a.Exec(`UPDATE users SET ui_language = 'fa' WHERE id = $1`, bobID)
	p.send(shared(alice, bobID, uuid.New()))
	mail := a.Mail.Next(t, "bob@b.test")
	address := link(mail.Unsubscribe)
	if !strings.Contains(mail.Text, mail.Unsubscribe) || !strings.Contains(mail.HTML, mail.Unsubscribe) {
		t.Error("the mail does not show the link")
	}

	// A scanner opens it, once and again: nothing changes.
	for range 2 {
		res, body := visit(t, "GET", address, "", "")
		if res.StatusCode != 200 || !strings.Contains(body, `<html lang="fa" dir="rtl">`) || !strings.Contains(body, `<form method="post">`) || off() != "[]" {
			t.Errorf("%d %s, off: %s", res.StatusCode, body, off())
		}
		for _, private := range []string{"bob", "Bob", bobID.String()} {
			if strings.Contains(body, private) {
				t.Errorf("the page tells whose it is: %s", body)
			}
		}
		h := res.Header
		if h.Get("Content-Type") != "text/html; charset=utf-8" || h.Get("Cache-Control") != "private, no-store" || h.Get("Referrer-Policy") != "no-referrer" ||
			!strings.Contains(h.Get("Content-Security-Policy"), "default-src 'none'") || len(res.Cookies()) != 0 {
			t.Errorf("%v", h)
		}
	}
	// Without the right token nothing happens either.
	for _, wrong := range []string{"", "?token=", "?token=x", "?token=" + strings.Repeat("0", 64)} {
		for _, method := range []string{"GET", "POST"} {
			if res, body := form(t, method, a.URL+notify.UnsubscribePath+wrong); res.StatusCode != 404 || strings.Contains(body, "<form") || off() != "[]" {
				t.Errorf("%s %s: %d, off: %s", method, wrong, res.StatusCode, off())
			}
		}
	}
	// One click switches off this type for this person and nothing else. Twice is no fault.
	for range 2 {
		if res, body := form(t, "POST", address); res.StatusCode != 200 || strings.Contains(body, "<form") || off() != "[[Bob playlist_shared_to_you]]" {
			t.Errorf("%d %s, off: %s", res.StatusCode, body, off())
		}
	}
	if n := a.Count(`SELECT COUNT(*) FROM notification_preferences`); n != 1 {
		t.Errorf("%d preferences were written", n)
	}
	a.Exec(`DELETE FROM notification_emails`)
	p.send(shared(alice, bobID, uuid.New()))
	p.send(withdrawn(bobID, uuid.New()))
	about := a.Mail.Next(t, "bob@b.test")
	if strings.Contains(about.Subject, "Alice") {
		t.Errorf("an email of the type that is off: %s", about.Subject)
	}
	p.emailsDone()
	a.Mail.None(t, "bob@b.test")
	if len(lines(bob, "")) != 3 {
		t.Error("the inbox does not go on")
	}

	// The token opens no session, and is no other kind of token.
	token := address[strings.LastIndex(address, "=")+1:]
	for path, body := range map[string]fields{
		"/v1/auth/verify-email": {"token": token}, "/v1/auth/confirm-email-change": {"token": token},
		"/v1/auth/reset-password": {"token": token, "new_password": "another password"},
	} {
		a.Browser().Refused(400, "invalid_token", "POST", path, body)
	}
	// It is stored as a hash only, and somebody else's is another one.
	if len(traces(a, token)) != 0 || a.Count(`SELECT COUNT(*) FROM river_job WHERE args::TEXT || errors::TEXT LIKE '%' || $1 || '%'`, token) != 0 {
		t.Error("the token is stored")
	}
	p.send(shared(alice, carolID, uuid.New()))
	if form(t, "POST", link(a.Mail.Next(t, "carol@b.test").Unsubscribe)); off() != "[[Bob playlist_shared_to_you] [Carol playlist_shared_to_you]]" {
		t.Errorf("off: %s", off())
	}
	// The link of another type switches off that one.
	if form(t, "POST", link(about.Unsubscribe)); off() != "[[Bob playlist_reciter_unavailable] [Bob playlist_shared_to_you] [Carol playlist_shared_to_you]]" {
		t.Errorf("off: %s", off())
	}
	bob.Send(204, "PUT", "/v1/me/notification-preferences/playlist_reciter_unavailable", fields{"email": true})
	if res, _ := form(t, "GET", a.URL+notify.UnsubscribePath+"?token="+strings.Repeat("0", 300)); res.StatusCode != 404 {
		t.Errorf("a token that is far too long: %d", res.StatusCode)
	}
	// In the settings it can be switched on again.
	carol.Send(204, "PUT", sharedEmails, fields{"email": true})
	if off() != "[[Bob playlist_shared_to_you]]" {
		t.Errorf("off: %s", off())
	}
}

// Jobs hold ids and nothing else, and no name or address stays in the queue.
func TestJobsHoldNoContent(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	_, bobID := join(a, "bob@b.test", "Bob")
	_, alice := join(a, "alice@b.test", "Alice")
	p.send(shared(alice, bobID, uuid.New()))
	args := a.Rows(`SELECT args::TEXT FROM river_job WHERE kind = 'notify.email'`)
	id := a.Rows(`SELECT id::TEXT FROM notifications`)[0][0]
	if want := fmt.Sprintf(`[[{"notification_id": "%s"}]]`, id); fmt.Sprint(args) != want {
		t.Errorf("%v, want %s", args, want)
	}
}

func TestCleaningTheInbox(t *testing.T) {
	storagetest.Env(t)
	a, p := startPost(t)
	_, bobID := join(a, "bob@b.test", "Bob")
	for name, times := range map[string][2]string{
		"read 91 days ago": {`NOW() - INTERVAL '91 days'`, `NOW() - INTERVAL '100 days'`}, "read 89 days ago": {`NOW() - INTERVAL '89 days'`, `NOW() - INTERVAL '300 days'`},
		"unread for a year": {`NULL`, `NOW() - INTERVAL '367 days'`}, "unread for 11 months": {`NULL`, `NOW() - INTERVAL '335 days'`},
	} {
		a.Exec(`INSERT INTO notifications (recipient_user_id, type, entity_type, entity_id, data, read_at, updated_at)
			VALUES ($1, 'playlist_reciter_unavailable', 'playlist', gen_random_uuid(), jsonb_build_object('reciter', $2::TEXT), `+times[0]+`, `+times[1]+`)`, bobID, name)
	}
	a.Exec(`INSERT INTO notification_unsubscribes (token_hash, user_id, type, created_at) SELECT d, $1, 'x', NOW() - make_interval(days => d) FROM unnest(ARRAY[1, 399, 401]) d`, bobID)
	a.Exec(`INSERT INTO notification_emails (user_id, type, job_id, claimed_at, sent_at) SELECT $1, 'x' || d, 1, NOW() - make_interval(days => d), NULL FROM unnest(ARRAY[1, 8]) d`, bobID)
	a.Process(queue.Worker) // a leader queues what is due when it starts
	eventually(t, "the daily job", func() bool {
		return a.Count(`SELECT COUNT(*) FROM river_job WHERE kind = 'privacy.clean' AND state = 'completed'`) == 1
	})
	if left := fmt.Sprint(a.Rows(`SELECT data ->> 'reciter' FROM notifications ORDER BY 1`)); left != "[[read 89 days ago] [unread for 11 months]]" {
		t.Error(left)
	}
	if left := fmt.Sprint(a.Rows(`SELECT token_hash FROM notification_unsubscribes ORDER BY 1`), a.Rows(`SELECT type FROM notification_emails`)); left != "[[1] [399]] [[x1]]" {
		t.Error(left)
	}
	_ = p
}
