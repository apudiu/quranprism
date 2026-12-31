//go:build integration

package app_test

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/apptest"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// mailpit is a real mail server that keeps what it gets.
func mailpit(t *testing.T) (port int, web string) {
	t.Helper()
	c, err := testcontainers.Run(t.Context(), "axllent/mailpit:v1.35.1", testcontainers.WithExposedPorts("1025/tcp", "8025/tcp"),
		testcontainers.WithWaitStrategy(wait.ForAll(wait.ForListeningPort("1025/tcp"), wait.ForHTTP("/readyz").WithPort("8025/tcp"))))
	testcontainers.CleanupContainer(t, c)
	if err != nil {
		t.Fatal(err)
	}
	smtp, err := c.MappedPort(t.Context(), "1025/tcp")
	if err != nil {
		t.Fatal(err)
	}
	web, err = c.PortEndpoint(t.Context(), "8025/tcp", "http")
	if err != nil {
		t.Fatal(err)
	}
	return int(smtp.Num()), web
}

func ask(t *testing.T, address string, into any) {
	t.Helper()
	if _, body := visit(t, http.MethodGet, address, "", ""); json.Unmarshal([]byte(body), into) != nil {
		t.Fatalf("%s: %s", address, body)
	}
}

// The way to a mailbox as it is live: worker, SMTP, and what the server made of it.
func TestTheRealMail(t *testing.T) {
	a, p := startPost(t)
	a.StopWorker()
	port, web := mailpit(t)
	real, err := mailer.NewSMTP(&config.Config{Mailer: config.MailerConfig{SMTPHost: "localhost", SMTPPort: port, From: "QuranPrism <no-reply@qp.test>"}}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	a.Process(queue.Worker, fx.Decorate(func(mailer.Mailer) mailer.Mailer { return real }))

	_, alice := join(a, "alice@b.test", "Alice")
	a.Exec(`UPDATE users SET name = $2 WHERE id = $1`, alice, "Alice\r\nBcc: eve@b.test evil.example") // from before names were checked
	languages := []string{"en", "fr", "zh-Hans", "fa", "bn"}
	for _, l := range languages {
		_, id := join(a, strings.ToLower(l)+"@b.test", l)
		a.Exec(`UPDATE users SET ui_language = $2 WHERE id = $1`, id, l)
		p.send(shared(alice, id, uuid.New()))
	}
	p.emailsDone()

	var box struct {
		Total    int
		Messages []struct {
			ID      string
			Subject string
			To, Bcc []struct{ Address string }
		}
	}
	ask(t, web+"/api/v1/messages", &box)
	if box.Total != len(languages) {
		t.Fatalf("%d mails, want %d", box.Total, len(languages))
	}
	subjects := map[string]bool{}
	for _, m := range box.Messages {
		subjects[m.Subject] = true
		if len(m.To) != 1 || len(m.Bcc) != 0 || strings.Contains(m.Subject, "evil.example") || !strings.Contains(m.Subject, "Alice Bcc eve") {
			t.Errorf("%+v", m)
		}
		language := strings.TrimSuffix(m.To[0].Address, "@b.test")
		var full struct{ HTML, Text string }
		ask(t, web+"/api/v1/message/"+m.ID, &full)
		dir := "ltr"
		if language == "fa" {
			dir = "rtl"
		}
		if !strings.Contains(strings.ToLower(full.HTML), `<html lang="`+language+`" dir="`+dir+`">`) || !strings.Contains(full.HTML, "/playlists/") || !strings.Contains(full.Text, "/playlists/") {
			t.Errorf("%s: %s\n%s", language, full.HTML, full.Text)
		}
		var headers map[string][]string
		ask(t, web+"/api/v1/message/"+m.ID+"/headers", &headers)
		link := strings.Trim(strings.Join(headers["List-Unsubscribe"], ""), "<>")
		if !slices.Equal(headers["List-Unsubscribe-Post"], []string{oneClick}) || !strings.Contains(full.Text, link) || !strings.Contains(link, "/v1/notifications/unsubscribe?token=") {
			t.Errorf("%v", headers)
		}
		if id := strings.Join(headers["Message-Id"], ""); !strings.HasPrefix(id, "<notification-") || !strings.HasSuffix(id, "@qp.test>") {
			t.Errorf("Message-ID %q", id)
		}
	}
	if len(subjects) != len(languages) {
		t.Errorf("subjects: %v", subjects)
	}
}

// LOC-9: the mails that protect an account come in its language too.
func TestAccountMailsInTheLanguageOfTheAccount(t *testing.T) {
	a := apptest.Start(t)
	body := apptest.SignUpBody("bob@b.test", password)
	body["ui_language"] = "fr"
	b := a.Browser()
	b.Send(202, "POST", "/v1/auth/signup", body)
	french := func(what, to string) string {
		t.Helper()
		m := a.Mail.Next(t, to)
		if !strings.Contains(m.HTML, `<html lang="fr"`) || !strings.Contains(m.Text, "Assalamou alaykoum") {
			t.Errorf("%s: %s", what, m.Text)
		}
		if m.Unsubscribe != "" {
			t.Errorf("%s can be switched off", what)
		}
		_, token, _ := strings.Cut(m.Text, "token=")
		return token[:64]
	}
	b.Send(204, "POST", "/v1/auth/verify-email", fields{"token": french("sign-up", "bob@b.test")})
	b.SignIn("bob@b.test", password)
	b.Send(202, "POST", "/v1/auth/forgot-password", fields{"email": "bob@b.test"})
	french("reset", "bob@b.test")
	b.Send(202, "POST", "/v1/auth/change-email", fields{"current_password": password, "new_email": "new@b.test"})
	french("old address", "bob@b.test")
	french("new address", "new@b.test")
}
