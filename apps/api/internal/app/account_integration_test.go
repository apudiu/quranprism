//go:build integration

package app_test

import (
	"errors"
	"io"
	"net"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/apudiu/quranprism/api/internal/apptest"
)

type fields = apptest.Fields

const (
	email    = "amina@b.test"
	password = "the first password"
)

func login(password string) fields { return fields{"email": email, "password": password} }

func TestAccountFromSignUpToSignOut(t *testing.T) {
	app := apptest.Start(t)
	phone, laptop := app.Browser(), app.Browser()

	phone.Refused(422, "password_too_short", "POST", "/v1/auth/signup", apptest.SignUpBody(email, "short"))
	phone.Refused(422, "invalid_email", "POST", "/v1/auth/signup", apptest.SignUpBody("Amina <a@b.test>", password))
	body := apptest.SignUpBody(" Amina@B.test ", password)
	body["ui_language"] = "fa"
	phone.Send(202, "POST", "/v1/auth/signup", body)
	phone.Refused(409, "email_taken", "POST", "/v1/auth/signup", apptest.SignUpBody(email, password))

	// ACC-2: until the address is confirmed, the account can do what a guest can.
	phone.Send(200, "POST", "/v1/auth/login", login(password))
	if me := phone.Send(200, "GET", "/v1/me", nil); me["email"] != email || me["email_verified_at"] != nil || me["ui_language"] != "fa" {
		t.Errorf("me before the address is confirmed: %v", me)
	}
	phone.Refused(403, "email_not_verified", "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": "c@d.test"})

	token := app.Mail.Token(t, email)
	phone.Send(204, "POST", "/v1/auth/verify-email", fields{"token": token})
	phone.Refused(400, "invalid_token", "POST", "/v1/auth/verify-email", fields{"token": token})

	laptop.SignIn(email, password)
	me := phone.Send(200, "GET", "/v1/me", nil)
	if me["email_verified_at"] == nil || len(me["groups"].([]any)) != 0 || len(me["permissions"].([]any)) != 0 {
		t.Errorf("me: %v", me)
	}
	phone.Refused(403, "insufficient_permissions", "GET", "/v1/admin/groups", nil)

	// The device that changes the password stays signed in, every other one does not.
	phone.Refused(422, "password_mismatch", "POST", "/v1/auth/change-password", fields{"current_password": "wrong", "new_password": "the second password"})
	phone.Send(204, "POST", "/v1/auth/change-password", fields{"current_password": password, "new_password": "the second password"})
	phone.Send(200, "POST", "/v1/auth/refresh", nil)
	laptop.Send(401, "POST", "/v1/auth/refresh", nil)
	if n := len(laptop.Cookies()); n != 0 {
		t.Errorf("a refused session leaves %d cookies", n)
	}

	// Two links; using one of them ends the other.
	phone.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": email})
	phone.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": email})
	first, second := app.Mail.Token(t, email), app.Mail.Token(t, email)
	phone.Send(204, "POST", "/v1/auth/reset-password", fields{"token": first, "new_password": "the third password"})
	for _, used := range []string{first, second} {
		phone.Refused(400, "invalid_token", "POST", "/v1/auth/reset-password", fields{"token": used, "new_password": "the fourth password"})
	}
	phone.Send(401, "POST", "/v1/auth/refresh", nil)
	phone.Send(200, "POST", "/v1/auth/login", login("the third password"))

	phone.Send(204, "POST", "/v1/auth/logout", nil)
	if n := len(phone.Cookies()); n != 0 {
		t.Errorf("signing out leaves %d cookies", n)
	}
}

func TestLinksEndByThemselves(t *testing.T) {
	app := apptest.Start(t)
	b := app.Browser()
	b.Send(202, "POST", "/v1/auth/signup", apptest.SignUpBody(email, password))
	b.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": email})
	verify, reset := app.Mail.Token(t, email), ""
	reset = app.Mail.Token(t, email)
	if n := app.Count(`SELECT COUNT(*) FROM password_reset_tokens WHERE expires_at <= NOW() + INTERVAL '1 hour'`); n != 1 {
		t.Error("a reset link works for longer than an hour (ACC-3)")
	}
	app.Exec(`UPDATE password_reset_tokens SET expires_at = NOW()`)
	app.Exec(`UPDATE email_verification_tokens SET expires_at = NOW()`)
	b.Refused(400, "invalid_token", "POST", "/v1/auth/verify-email", fields{"token": verify})
	b.Refused(400, "invalid_token", "POST", "/v1/auth/reset-password", fields{"token": reset, "new_password": password})
}

// accounts.md: nobody learns from an answer whether an address has an account.
func TestNoAnswerTellsWhetherAnAddressIsKnown(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(email, password)
	for _, path := range []string{"/v1/auth/forgot-password", "/v1/auth/resend-verification"} {
		for _, address := range []string{"nobody@b.test", "no address", "nul\x00@b.test"} {
			b.Send(202, "POST", path, fields{"email": address})
		}
		app.Mail.None(t, "nobody@b.test")
	}
	b.Refused(401, "invalid_credentials", "POST", "/v1/auth/login", fields{"email": "nobody@b.test", "password": password})
	b.Refused(401, "invalid_credentials", "POST", "/v1/auth/login", fields{"email": "nul\x00@b.test", "password": password})

	app = apptest.Start(t)
	app.Mail.Fails = errors.New("the mail server is away")
	app.Browser().Send(202, "POST", "/v1/auth/signup", apptest.SignUpBody(email, password))
	app.Browser().Send(202, "POST", "/v1/auth/forgot-password", fields{"email": email})
}

// PRV-18 and S13: which texts were accepted, and when.
func TestSignUpRecordsWhatWasAccepted(t *testing.T) {
	app := apptest.Start(t)
	b := app.Browser()
	body := apptest.SignUpBody(email, password)
	body["tos_accepted"] = false
	b.Refused(422, "terms_not_accepted", "POST", "/v1/auth/signup", body)
	body = apptest.SignUpBody(email, password)
	body["terms_version"] = "2020-01-01"
	b.Send(422, "POST", "/v1/auth/signup", body)
	if n := app.Count(`SELECT COUNT(*) FROM users`); n != 0 {
		t.Fatalf("%d accounts without consent", n)
	}
	b.Send(202, "POST", "/v1/auth/signup", apptest.SignUpBody(email, password))
	if n := app.Count(`SELECT COUNT(DISTINCT kind) FROM consents JOIN users u ON u.id = user_id
		WHERE u.email = $1 AND kind IN ('terms', 'privacy', 'minimum_age') AND version = $2
		AND given_at > NOW() - INTERVAL '1 minute'`, email, apptest.TermsVersion); n != 3 {
		t.Errorf("%d kinds of consent, want 3", n)
	}
}

func TestProfile(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(email, password)
	me := b.Send(200, "PATCH", "/v1/me", fields{"name": " Amina K. ", "avatar_url": "https://img.test/a.png", "ui_language": "zh-Hans"})
	if me["name"] != "Amina K." || me["avatar_url"] != "https://img.test/a.png" || me["ui_language"] != "zh-Hans" {
		t.Errorf("changed: %v", me)
	}
	me = b.Send(200, "PATCH", "/v1/me", fields{"avatar_url": ""})
	if _, there := me["avatar_url"]; there || me["name"] != "Amina K." || me["ui_language"] != "zh-Hans" {
		t.Errorf("without the picture: %v", me)
	}
	for name, body := range map[string]fields{
		"no name": {"name": "  "}, "two lines": {"name": "a\nb"}, "a script": {"avatar_url": "javascript:alert(1)"},
		"plain http": {"avatar_url": "http://img.test/a.png"}, "a language we do not have": {"ui_language": "xx"},
	} {
		if status, _ := b.Do("PATCH", "/v1/me", body); status != 422 {
			t.Errorf("%s: %d", name, status)
		}
	}
}

func TestLockout(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(email, password)
	locked := func(want bool, address, password string) {
		t.Helper()
		status, p := b.Do("POST", "/v1/auth/login", fields{"email": address, "password": password})
		if got := status == 429 && p["code"] == "account_locked"; got != want {
			t.Fatalf("locked is %v, want %v: %d %v", got, want, status, p)
		}
		if wait, _ := strconv.Atoi(b.Header.Get("Retry-After")); want != (wait > 890 && wait <= 900) {
			t.Fatalf("Retry-After: %q", b.Header.Get("Retry-After"))
		}
	}

	// A success in between begins the count anew.
	for range 9 {
		locked(false, email, "wrong password")
	}
	locked(false, email, password)
	for range 10 {
		locked(false, email, "wrong password")
	}
	locked(true, email, password)
	locked(true, " Amina@B.TEST", password)

	// Whether the address has an account makes no difference.
	for range 10 {
		locked(false, "nobody@b.test", password)
	}
	locked(true, "nobody@b.test", password)

	// It ends 15 minutes after the last failure, and does not grow by trying.
	app.Exec(`UPDATE login_attempts SET created_at = created_at - INTERVAL '15 minutes'`)
	locked(false, email, "wrong password")
	locked(false, email, password)

	// Whoever reads the mailbox gets in.
	for range 10 {
		locked(false, email, "wrong password")
	}
	b.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": email})
	b.Send(204, "POST", "/v1/auth/reset-password", fields{"token": app.Mail.Token(t, email), "new_password": password})
	locked(false, email, password)
}

func TestGuessesSentTogetherAreAllCounted(t *testing.T) {
	app := apptest.Start(t)
	app.SignUp(email, password)
	var wg sync.WaitGroup
	var mu sync.Mutex
	answers := map[int]int{}
	for range 40 {
		b := app.Browser()
		wg.Go(func() {
			status, _ := b.Do("POST", "/v1/auth/login", login("wrong password"))
			mu.Lock()
			defer mu.Unlock()
			answers[status]++
		})
	}
	wg.Wait()
	if answers[401] != 10 || answers[429] != 30 {
		t.Errorf("answers: %v, want ten 401 and thirty 429", answers)
	}
}

// ACC-5: a refresh token works once, and an old one that comes back ends the session.
func TestRefreshRotation(t *testing.T) {
	app := apptest.Start(t)
	phone, laptop := app.SignUp(email, password), app.Browser()
	laptop.SignIn(email, password)

	stolen := phone.Clone()
	phone.Send(200, "POST", "/v1/auth/refresh", nil)
	if phone.Cookies()[0].Value == stolen.Cookies()[0].Value {
		t.Fatal("the token stayed the same")
	}
	// An answer that got lost is asked for again, and both go on.
	again := stolen.Clone()
	again.Send(200, "POST", "/v1/auth/refresh", nil)
	again.Send(200, "POST", "/v1/auth/refresh", nil)
	phone.Send(200, "POST", "/v1/auth/refresh", nil)

	app.Exec(`UPDATE refresh_sessions SET rotated_at = rotated_at - INTERVAL '31 seconds'`)
	stolen.Send(401, "POST", "/v1/auth/refresh", nil)
	phone.Send(401, "POST", "/v1/auth/refresh", nil)
	again.Send(401, "POST", "/v1/auth/refresh", nil)
	laptop.Send(200, "POST", "/v1/auth/refresh", nil) // a sign-in of its own

	laptop.Send(204, "POST", "/v1/auth/logout", nil)
	app.Exec(`UPDATE refresh_sessions SET expires_at = NOW()`)
	laptop.SignIn(email, password)
	app.Exec(`UPDATE refresh_sessions SET expires_at = NOW()`)
	laptop.Send(401, "POST", "/v1/auth/refresh", nil)
}

// A client that stops sending ends the context of its request, though it still reads the
// answer. The end of a family must not depend on it.
func TestAStolenTokenCannotHurryPastTheEndOfItsFamily(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(email, password)
	for range 10 {
		b.SignIn(email, password)
		old := b.Cookies()[0].Value
		b.Send(200, "POST", "/v1/auth/refresh", nil)
		app.Exec(`UPDATE refresh_sessions SET rotated_at = rotated_at - INTERVAL '31 seconds'`)

		conn, err := net.Dial("tcp", strings.TrimPrefix(app.URL, "http://"))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := io.WriteString(conn, "POST /v1/auth/refresh HTTP/1.1\r\nHost: x\r\nCookie: qp_refresh="+old+"\r\nContent-Length: 0\r\n\r\n"); err != nil {
			t.Fatal(err)
		}
		if err := conn.(*net.TCPConn).CloseWrite(); err != nil {
			t.Fatal(err)
		}
		_, _ = io.Copy(io.Discard, conn)
		_ = conn.Close()
		b.Send(401, "POST", "/v1/auth/refresh", nil)
	}
}

// Two tabs of one browser that ask at the same moment, each with the cookie of before.
// Both stay signed in, whichever of the two new cookies the browser keeps.
func TestTwoTabsRefreshAtOnce(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(email, password)
	for range 20 {
		one, two := b.Clone(), b.Clone()
		var wg sync.WaitGroup
		for _, tab := range []*apptest.Browser{one, two} {
			wg.Go(func() {
				if status, p := tab.Do("POST", "/v1/auth/refresh", nil); status != 200 {
					t.Errorf("one of two tabs: %d %v", status, p)
				}
			})
		}
		wg.Wait()
		one.Send(200, "POST", "/v1/auth/refresh", nil)
		two.Send(200, "POST", "/v1/auth/refresh", nil)
		one.Send(200, "GET", "/v1/me", nil)
		b = two
	}
}

func TestSignOutEndsTheWholeFamily(t *testing.T) {
	app := apptest.Start(t)
	phone := app.SignUp(email, password)
	old := phone.Clone()
	phone.Send(200, "POST", "/v1/auth/refresh", nil)
	phone.Send(204, "POST", "/v1/auth/logout", nil)
	old.Send(401, "POST", "/v1/auth/refresh", nil)

	laptop := app.Browser()
	phone.SignIn(email, password)
	laptop.SignIn(email, password)
	phone.Send(204, "POST", "/v1/auth/logout-everywhere", nil)
	if n := len(phone.Cookies()); n != 0 {
		t.Errorf("%d cookies are left", n)
	}
	laptop.Send(401, "POST", "/v1/auth/refresh", nil)
}

// A refresh that runs beside "sign out everywhere" must not leave a session behind.
func TestNoSessionSurvivesTheEndOfAll(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(email, password)
	for range 15 {
		b.SignIn(email, password)
		var wg sync.WaitGroup
		for range 6 {
			twin := b.Clone()
			wg.Go(func() {
				for range 4 {
					if status, _ := twin.Do("POST", "/v1/auth/refresh", nil); status != 200 {
						return
					}
				}
			})
		}
		wg.Go(func() { b.Do("POST", "/v1/auth/logout-everywhere", nil) })
		wg.Wait()
		if n := app.Count(`SELECT COUNT(*) FROM refresh_sessions WHERE revoked_at IS NULL`); n != 0 {
			t.Fatalf("%d sessions are left", n)
		}
	}
}

// A database that is away must not sign anybody out.
func TestRefreshKeepsTheCookieWhenTheDatabaseIsAway(t *testing.T) {
	app := apptest.Start(t)
	b := app.SignUp(email, password)
	app.Pool.Close()
	b.Send(500, "POST", "/v1/auth/refresh", nil)
	if len(b.Cookies()) != 1 {
		t.Error("the cookie is gone")
	}
}

// ACC-10.
func TestEmailChange(t *testing.T) {
	const newEmail = "new@b.test"
	app := apptest.Start(t)
	b := app.SignUp(email, password)
	ask := func() (old, fresh string) {
		t.Helper()
		b.Send(202, "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": newEmail})
		return app.Mail.Token(t, email), app.Mail.Token(t, newEmail)
	}
	confirm := func(token string, changed bool) {
		t.Helper()
		if p := b.Send(200, "POST", "/v1/auth/confirm-email-change", fields{"token": token}); p["changed"] != changed {
			t.Fatalf("changed: %v, want %v", p["changed"], changed)
		}
	}
	dead := func(tokens ...string) {
		t.Helper()
		for _, token := range tokens {
			b.Refused(400, "invalid_token", "POST", "/v1/auth/confirm-email-change", fields{"token": token})
		}
	}
	address := func(want string) {
		t.Helper()
		if me := b.Send(200, "GET", "/v1/me", nil); me["email"] != want {
			t.Fatalf("the address is %v, want %s", me["email"], want)
		}
	}

	app.SignUp("taken@b.test", password)
	b.Refused(422, "password_mismatch", "POST", "/v1/auth/change-email", fields{"current_password": "wrong", "new_email": newEmail})
	b.Refused(422, "same_email", "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": email})
	b.Refused(409, "email_taken", "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": "taken@b.test"})

	// Another wish, a cancelled one, one that is too old and a new password end the links.
	old1, new1 := ask()
	old2, new2 := ask()
	dead(old1, new1)
	b.Send(204, "POST", "/v1/auth/cancel-email-change", nil)
	dead(old2, new2)
	old3, new3 := ask()
	app.Exec(`UPDATE email_changes SET expires_at = NOW()`)
	dead(old3, new3)
	old4, new4 := ask()
	b.Send(204, "POST", "/v1/auth/change-password", fields{"current_password": password, "new_password": password})
	dead(old4, new4)

	// One side alone changes nothing, in whatever order, and not by asking twice.
	oldLink, newLink := ask()
	if me := b.Send(200, "GET", "/v1/me", nil); me["pending_email"] != newEmail {
		t.Errorf("pending: %v", me)
	}
	confirm(newLink, false)
	dead(newLink)
	address(email)
	b.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": email})
	reset := app.Mail.Token(t, email)
	confirm(oldLink, true)
	dead(oldLink)
	address(newEmail)
	if me := b.Send(200, "GET", "/v1/me", nil); me["pending_email"] != nil || me["email_verified_at"] == nil {
		t.Errorf("after the change: %v", me)
	}
	b.Refused(400, "invalid_token", "POST", "/v1/auth/reset-password", fields{"token": reset, "new_password": "an intruder's one"})
	b.Refused(401, "invalid_credentials", "POST", "/v1/auth/login", login(password))
	b.SignIn(newEmail, password)

	// Somebody else signs up with the address while the change is under way.
	b.Send(202, "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": email})
	oldLink, newLink = app.Mail.Token(t, newEmail), app.Mail.Token(t, email)
	confirm(oldLink, false)
	app.SignUp(email, password)
	b.Refused(409, "email_taken", "POST", "/v1/auth/confirm-email-change", fields{"token": newLink})
	address(newEmail)
}

func TestEveryLimitSaysWhenToComeBack(t *testing.T) {
	app := apptest.Start(t)
	b := app.Browser()
	for range 5 {
		b.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": email})
	}
	b.Refused(429, "rate_limited", "POST", "/v1/auth/forgot-password", fields{"email": email})
	if wait, _ := strconv.Atoi(b.Header.Get("Retry-After")); wait < 3590 || wait > 3600 {
		t.Errorf("Retry-After: %q", b.Header.Get("Retry-After"))
	}
}
