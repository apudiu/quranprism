package mailer

import (
	"bytes"
	"errors"
	"log/slog"
	"strings"
	"testing"

	gomail "github.com/wneessen/go-mail"
)

func TestName(t *testing.T) {
	for in, want := range map[string]string{
		"Amina": "Amina", "  A.  Apu ": "A. Apu", "Dr.Amina": "Dr. Amina",
		"http://evil.example/x":          "http evil. example x",
		"see evil.example now":           "see evil. example now",
		"evil\u3002example":              "evil\u3002 example",
		"a@evil.example":                 "a evil. example",
		"evil.\u2060example":             "evil. example",
		"Amina\r\nBcc: x@evil.example":   "Amina Bcc x evil. example",
		"a\u2028b\u2029c\x00d\u0085e":    "a b c d e",
		"\u202eanimA\u2069\u2068":        "animA",
		"Am\u200bi\u202ena":              "Amina",
		"<b>Amina</b>":                   "b Amina b",
		"\u0639\u0644\u06cc\u200c\u0631": "\u0639\u0644\u06cc\u200c\u0631",
		strings.Repeat("a", 51):          strings.Repeat("a", 50) + "…",
		"":                               "", " \t": "", "://": "", "\u200d": "",
	} {
		if want != "" {
			want = "\u2068" + want + "\u2069"
		}
		if got := Name(in); got != want {
			t.Errorf("%q became %q, want %q", in, got, want)
		}
	}
}

var letter = Letter{
	Language: "fa", Subject: `S <&"`, Before: []string{`<script>alert("x")</script>`}, After: []string{"after"},
	Button: Link{"Press", "https://qp.test/a?b=1&c=2"}, Foot: []Link{{"Stop", "https://qp.test/stop"}},
}

func TestLetter(t *testing.T) {
	m, err := letter.Mail("a@b.test")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`lang="fa" dir="rtl"`, `&lt;script&gt;`, `href="https://qp.test/a?b=1&amp;c=2"`, `href="https://qp.test/stop"`, "after"} {
		if !strings.Contains(m.HTML, want) {
			t.Errorf("no %s in %s", want, m.HTML)
		}
	}
	// Nothing is loaded: whoever opens it stays unseen.
	for _, never := range []string{"<script", "<img", "url(", "<link", "@import"} {
		if strings.Contains(m.HTML, never) {
			t.Errorf("%s in %s", never, m.HTML)
		}
	}
	for _, want := range []string{greetings["fa"], `<script>alert("x")</script>`, "Press:\nhttps://qp.test/a?b=1&c=2\n", "Stop:\nhttps://qp.test/stop\n"} {
		if !strings.Contains(m.Text, want) {
			t.Errorf("no %s in %s", want, m.Text)
		}
	}
	for language, dir := range map[string]string{"en": "ltr", "fa": "rtl", "bn": "ltr"} {
		if Dir(language) != dir {
			t.Errorf("%s runs %s", language, Dir(language))
		}
	}
}

func TestMessage(t *testing.T) {
	m := &smtpMailer{from: "QuranPrism <no-reply@qp.test>", log: slog.New(slog.DiscardHandler)}
	mail, err := letter.Mail("a@b.test")
	if err != nil {
		t.Fatal(err)
	}
	mail.Subject = "one\r\nBcc: c@d.test"
	mail.ID, mail.Unsubscribe = "n-1", "https://qp.test/stop?token="+strings.Repeat("a", 64)
	msg, err := m.message(mail)
	if err != nil {
		t.Fatal(err)
	}
	var raw bytes.Buffer
	if _, err := msg.WriteTo(&raw); err != nil {
		t.Fatal(err)
	}
	head, body, _ := strings.Cut(raw.String(), "\r\n\r\n")
	unfolded := strings.ReplaceAll(head, "\r\n ", " ")
	for _, want := range []string{
		"Message-ID: <n-1@qp.test>", "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
		"List-Unsubscribe: <" + mail.Unsubscribe + ">", "multipart/alternative",
	} {
		if !strings.Contains(unfolded, want) {
			t.Errorf("no %q in %s", want, unfolded)
		}
	}
	for line := range strings.SplitSeq(head, "\r\n") {
		if strings.HasPrefix(strings.ToLower(line), "bcc") {
			t.Errorf("a subject has made a header: %s", head)
		}
	}
	if text, html := strings.Index(body, "text/plain"), strings.Index(body, "text/html"); text < 0 || html < text {
		t.Errorf("the HTML has to come last: %d, %d", text, html)
	}
	if _, err := m.message(Mail{To: "a@b.test"}); err == nil {
		t.Error("a mail without words")
	}
}

func TestErrorsDoNotNameTheRecipient(t *testing.T) {
	cause := &gomail.SendError{}
	err := error(withoutAddress{errors.Join(errors.New("550 <amina@b.test>: no such user"), cause), "amina@b.test"})
	if strings.Contains(err.Error(), "amina") || !strings.Contains(err.Error(), "550 <***>") {
		t.Error(err)
	}
	for _, answer := range []string{"550 AMINA@B.TEST unknown", "550 mailbox amina is full", "user Amina,amina gone", "amina", "no Amina+News@b.test here"} {
		for _, address := range []string{"amina@b.test", "amina+news@b.test"} {
			if s := (withoutAddress{errors.New(answer), address}).Error(); strings.Contains(strings.ToLower(s), "amina") {
				t.Errorf("%q still says %q", answer, s)
			}
		}
	}
	if s := (withoutAddress{errors.New("550 animals"), "a@b.test"}).Error(); s != "550 animals" {
		t.Errorf("%q", s)
	}
	if !errors.Is(err, error(cause)) {
		t.Error("the cause is lost")
	}
}
