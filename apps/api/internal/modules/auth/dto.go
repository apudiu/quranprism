package auth

import (
	"time"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/modules/user"
)

// SignupRequest is the body of POST /v1/auth/signup.
type SignupRequest struct {
	Email       string          `json:"email"`
	Password    string          `json:"password" doc:"At least 8 characters and at most 72 bytes."`
	Name        string          `json:"name"`
	UILanguage  user.UILanguage `json:"ui_language,omitempty"`
	ToSAccepted bool            `json:"tos_accepted" doc:"The box: agrees to the terms and the privacy policy, and is at least 16 years old."`
	// When a text changes, its new version goes here. A page that still shows the old one
	// is then refused instead of recording something that nobody has read.
	TermsVersion string `json:"terms_version" enum:"2026-12-31" doc:"The version of the texts that were shown. It is kept with the time (PRV-18)."`
}

// SignupResponse is the body of an accepted sign-up.
type SignupResponse struct {
	UserID           uuid.UUID `json:"user_id" format:"uuid"`
	VerificationSent bool      `json:"verification_sent"`
}

// LoginRequest is the body of POST /v1/auth/login.
type LoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// LoginResponse is the body of a sign-in. The refresh token is in an HttpOnly
// cookie and not here.
type LoginResponse struct {
	User            user.User `json:"user"`
	AccessToken     string    `json:"access_token"`
	AccessExpiresAt time.Time `json:"access_expires_at"`
	// DeletionCancelled is left out when it is false.
	DeletionCancelled bool `json:"deletion_cancelled,omitempty" doc:"The account was to be deleted, and signing in has stopped that (PRV-4). The page says so."`
}

// RefreshResponse is the body of a refresh.
type RefreshResponse struct {
	AccessToken     string    `json:"access_token"`
	AccessExpiresAt time.Time `json:"access_expires_at"`
}

// VerifyEmailRequest is the body of POST /v1/auth/verify-email.
type VerifyEmailRequest struct {
	Token string `json:"token"`
}

// ResendVerificationRequest is the body of POST /v1/auth/resend-verification.
type ResendVerificationRequest struct {
	Email string `json:"email"`
}

// ForgotPasswordRequest is the body of POST /v1/auth/forgot-password.
type ForgotPasswordRequest struct {
	Email string `json:"email"`
}

// ResetPasswordRequest is the body of POST /v1/auth/reset-password.
type ResetPasswordRequest struct {
	Token       string `json:"token"`
	NewPassword string `json:"new_password" doc:"At least 8 characters and at most 72 bytes."`
}

// ChangePasswordRequest is the body of POST /v1/auth/change-password.
type ChangePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password" doc:"At least 8 characters and at most 72 bytes."`
}

// ChangeEmailRequest is the body of POST /v1/auth/change-email.
type ChangeEmailRequest struct {
	CurrentPassword string `json:"current_password"`
	NewEmail        string `json:"new_email"`
}

// ConfirmEmailChangeRequest is the body of POST /v1/auth/confirm-email-change.
type ConfirmEmailChangeRequest struct {
	Token string `json:"token"`
}

// ConfirmEmailChangeResponse says how far the change is.
type ConfirmEmailChangeResponse struct {
	Changed bool `json:"changed" doc:"False while the other address has not confirmed yet."`
}
