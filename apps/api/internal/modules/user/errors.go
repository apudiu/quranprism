package user

import (
	"net/http"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

var (
	ErrNotFound         = httperr.New(http.StatusNotFound, "user_not_found", "user not found")
	ErrEmailTaken       = httperr.New(http.StatusConflict, "email_taken", "an account with that email already exists")
	ErrEmailNotVerified = httperr.New(http.StatusForbidden, "email_not_verified", "confirm your email address first")
	ErrDisabled         = httperr.New(http.StatusForbidden, "account_disabled", "this account has been disabled")
)
