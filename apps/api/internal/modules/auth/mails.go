package auth

import (
	"fmt"
	"net/url"
	"strings"

	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
)

// These mails belong to the safety of an account: nobody can switch them off, and they come in
// the language of the account (LOC-9). None repeats the name somebody signed up with: with
// it, anybody could send words of their own to any address.

type mailKind int

const (
	verificationMail mailKind = iota
	resetMail
	oldAddressMail
	newAddressMail
)

// pages of the web app that take the token.
var pages = map[mailKind]string{
	verificationMail: "/verify-email", resetMail: "/reset-password",
	oldAddressMail: "/confirm-email-change", newAddressMail: "/confirm-email-change",
}

// letter writes one of them. newEmail is only for the one to the old address. The token stands
// behind a #, which a browser keeps to itself, so that no server on the way has it in its log.
func (s *Service) letter(kind mailKind, language, to, token, newEmail string) (mailer.Mail, error) {
	w, ok := mailWords[user.UILanguage(language)][kind]
	if !ok {
		w = mailWords[user.DefaultUILanguage][kind]
	}
	before := make([]string, len(w.before))
	for i, p := range w.before {
		before[i] = strings.ReplaceAll(p, "{address}", mailer.Isolate(newEmail))
	}
	m, err := mailer.Letter{
		Language: language, Subject: w.subject, Before: before, After: []string{w.after},
		Button: mailer.Link{Words: w.button, URL: s.cfg.App.BaseURL + pages[kind] + "#" + url.Values{"token": {token}}.Encode()},
	}.Mail(to)
	if err != nil {
		return m, fmt.Errorf("auth: write mail: %w", err)
	}
	return m, nil
}
