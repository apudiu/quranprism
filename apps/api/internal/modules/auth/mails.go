package auth

import (
	"net/url"

	"github.com/apudiu/quranprism/api/internal/platform/mailer"
)

// The texts are English for now; LOC-9 asks for the user's language, which the account
// holds. No text repeats the name somebody signed up with: with it, anybody could send
// words of their own to any address.

func (s *Service) link(page, token string) string {
	return s.cfg.App.BaseURL + page + "?" + url.Values{"token": {token}}.Encode()
}

func (s *Service) verificationMail(to, token string) mailer.Mail {
	return mailer.Mail{To: to, Subject: "Confirm your QuranPrism email address", Text: `Assalamu alaikum,

open this link to confirm your email address:

` + s.link("/verify-email", token) + `

It works once and for 24 hours. If you did not create an account at QuranPrism, ignore this email.

QuranPrism
`}
}

func (s *Service) resetMail(to, token string) mailer.Mail {
	return mailer.Mail{To: to, Subject: "Choose a new QuranPrism password", Text: `Assalamu alaikum,

somebody asked for a new password for your account. Open this link to choose one:

` + s.link("/reset-password", token) + `

It works once and for 1 hour. If it was not you, ignore this email: your password stays as it is.

QuranPrism
`}
}

func (s *Service) oldAddressMail(to, newEmail, token string) mailer.Mail {
	return mailer.Mail{To: to, Subject: "Confirm that your QuranPrism email address changes", Text: `Assalamu alaikum,

somebody who is signed in to your account asked to change its email address to:

` + newEmail + `

If it was you, open this link. The new address has to be confirmed as well:

` + s.link("/confirm-email-change", token) + `

It works once and for 24 hours. If it was not you, do not open it, and change your password.

QuranPrism
`}
}

func (s *Service) newAddressMail(to, token string) mailer.Mail {
	return mailer.Mail{To: to, Subject: "Confirm your new QuranPrism email address", Text: `Assalamu alaikum,

open this link to use this address for your account. The old address has to confirm the change as well:

` + s.link("/confirm-email-change", token) + `

It works once and for 24 hours. If you did not ask for this, ignore this email.

QuranPrism
`}
}
