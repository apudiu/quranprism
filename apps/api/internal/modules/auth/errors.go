package auth

import (
	"net/http"
	"time"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

var (
	// ErrInvalidCredentials does not say which of the two is wrong.
	ErrInvalidCredentials = httperr.New(http.StatusUnauthorized, "invalid_credentials", "invalid email or password")

	// ErrInvalidToken covers links that are unknown, used or too old, and does not say which.
	ErrInvalidToken = httperr.New(http.StatusBadRequest, "invalid_token", "this link is invalid or has expired")

	// ErrNoEmailChange: none is under way, or it was too long ago.
	ErrNoEmailChange = httperr.New(http.StatusNotFound, "no_email_change", "no change of the address is under way")

	// ErrPasswordMismatch is no 401: the session is fine, and a client would renew it and
	// ask again.
	ErrPasswordMismatch = httperr.InvalidAs("password_mismatch", "current_password", "the current password is wrong")
)

// accountLocked is the lockout of ACC-9.
func accountLocked(left time.Duration) error {
	return httperr.TooManyRequests("account_locked", "too many failed attempts; try again later", left)
}
