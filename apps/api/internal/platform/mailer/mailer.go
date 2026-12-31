// Package mailer is the application's outbound email gateway.
//
// One SMTP implementation works for both environments: dev points at
// Mailpit (plain text, no auth, port 1025) and prod points at AWS SES
// SMTP (TLS + STARTTLS auth on port 587). All toggles are env-driven via
// platform/config — no separate build tag, no separate impl.
//
// The words of a mail belong to the module that sends it. Letter gives all of them one form.
package mailer

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"strings"

	gomail "github.com/wneessen/go-mail"

	"github.com/apudiu/quranprism/api/internal/platform/config"
)

// Mail is the payload accepted by Mailer.Send.
type Mail struct {
	To      string
	Subject string
	HTML    string // at least one of HTML and Text
	Text    string

	// ID is the same for every try of one mail, so that a mailbox that got it twice shows it
	// once. Empty: a random one.
	ID string
	// Unsubscribe is the address of RFC 8058, for mails that people can switch off. A mail
	// program posts to it without asking, or shows it.
	Unsubscribe string
}

// Mailer is the abstraction every module talks to.
//
// Test doubles implement this interface directly; production wires the
// SMTP-backed impl provided by NewSMTP.
type Mailer interface {
	Send(ctx context.Context, m Mail) error
}

type smtpMailer struct {
	client *gomail.Client
	from   string
	log    *slog.Logger
}

// NewSMTP builds the SMTP-backed Mailer from configured connection
// details. Returned via the Mailer interface so callers can be doubled.
func NewSMTP(cfg *config.Config, log *slog.Logger) (Mailer, error) {
	opts := []gomail.Option{
		gomail.WithPort(cfg.Mailer.SMTPPort),
		gomail.WithTLSPolicy(tlsPolicy(cfg.Mailer.TLSPolicy)),
	}
	if cfg.Mailer.User != "" {
		opts = append(opts,
			gomail.WithSMTPAuth(gomail.SMTPAuthLogin),
			gomail.WithUsername(cfg.Mailer.User),
			gomail.WithPassword(cfg.Mailer.Password),
		)
	}
	c, err := gomail.NewClient(cfg.Mailer.SMTPHost, opts...)
	if err != nil {
		return nil, fmt.Errorf("mailer: client: %w", err)
	}
	return &smtpMailer{
		client: c,
		from:   cfg.Mailer.From,
		log:    log.With("subsystem", "mailer"),
	}, nil
}

func (m *smtpMailer) Send(ctx context.Context, mail Mail) error {
	msg, err := m.message(mail)
	if err != nil {
		return err
	}
	if err := m.client.DialAndSendWithContext(ctx, msg); err != nil {
		if !msg.IsDelivered() {
			return fmt.Errorf("mailer: send: %w", withoutAddress{err, mail.To})
		}
		// The server has taken it, and only saying goodbye failed. Sent again, it would arrive twice.
		m.log.Warn("the connection to the mail server did not close well", "err", withoutAddress{err, mail.To})
	}
	m.log.Debug("mail sent") // neither to whom nor what about: that is between us and them
	return nil
}

func (m *smtpMailer) message(mail Mail) (*gomail.Msg, error) {
	if mail.HTML == "" && mail.Text == "" {
		return nil, errors.New("mailer: empty body")
	}
	msg := gomail.NewMsg()
	if err := msg.From(m.from); err != nil {
		return nil, fmt.Errorf("mailer: from: %w", err)
	}
	if err := msg.To(mail.To); err != nil {
		return nil, fmt.Errorf("mailer: to: %w", withoutAddress{err, mail.To})
	}
	msg.Subject(mail.Subject)
	if mail.ID != "" {
		_, domain, _ := strings.Cut(msg.GetFrom()[0].Address, "@")
		msg.SetMessageIDWithValue(mail.ID + "@" + domain)
	}
	if mail.Unsubscribe != "" {
		msg.SetGenHeader(gomail.HeaderListUnsubscribe, "<"+mail.Unsubscribe+">")
		msg.SetGenHeader(gomail.HeaderListUnsubscribePost, "List-Unsubscribe=One-Click")
	}
	// The best form comes last (RFC 2046, 5.1.4): programs show the last one that they can.
	switch {
	case mail.HTML == "":
		msg.SetBodyString(gomail.TypeTextPlain, mail.Text)
	case mail.Text == "":
		msg.SetBodyString(gomail.TypeTextHTML, mail.HTML)
	default:
		msg.SetBodyString(gomail.TypeTextPlain, mail.Text)
		msg.AddAlternativeString(gomail.TypeTextHTML, mail.HTML)
	}
	return msg, nil
}

// withoutAddress hides who a mail was for. What a mail server answers often repeats it, and
// the error of a job is kept in the database.
type withoutAddress struct {
	error
	address string
}

func (e withoutAddress) Error() string {
	s := anyAddress.ReplaceAllString(e.error.Error(), "***")
	// Servers also write the part before the @ alone, and in capitals.
	name, _, _ := strings.Cut(e.address, "@")
	untagged, _, _ := strings.Cut(name, "+")
	for _, n := range []string{name, untagged} {
		if n == "" {
			continue
		}
		word := regexp.MustCompile(`(?i)(^|[^\pL\pN])` + regexp.QuoteMeta(n) + `($|[^\pL\pN])`)
		for word.MatchString(s) { // two next to each other share the sign between them
			s = word.ReplaceAllString(s, "${1}***${2}")
		}
	}
	return s
}

var anyAddress = regexp.MustCompile(`[^\s<>"'(),:;]+@[^\s<>"'(),:;]+`)

func (e withoutAddress) Unwrap() error { return e.error }

func tlsPolicy(s string) gomail.TLSPolicy {
	switch s {
	case "mandatory":
		return gomail.TLSMandatory
	case "opportunistic":
		return gomail.TLSOpportunistic
	default:
		return gomail.NoTLS
	}
}
