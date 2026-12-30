package auth

import (
	"time"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/modules/user"
)

// SignupRequest — POST /v1/auth/signup body. ToSAccepted enforces PRV-18.
type SignupRequest struct {
	Email       string `json:"email"`
	Password    string `json:"password"`
	Name        string `json:"name"`
	ToSAccepted bool   `json:"tos_accepted"`
}

// LoginRequest — POST /v1/auth/login body.
type LoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// VerifyEmailRequest — POST /v1/auth/verify-email body.
type VerifyEmailRequest struct {
	Token string `json:"token"`
}

// ResendVerificationRequest — POST /v1/auth/resend-verification body.
type ResendVerificationRequest struct {
	Email string `json:"email"`
}

// ForgotPasswordRequest — POST /v1/auth/forgot-password body.
type ForgotPasswordRequest struct {
	Email string `json:"email"`
}

// ResetPasswordRequest — POST /v1/auth/reset-password body.
type ResetPasswordRequest struct {
	Token       string `json:"token"`
	NewPassword string `json:"new_password"`
}

// ChangePasswordRequest — POST /v1/auth/change-password body.
type ChangePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

// SignupResponse is the body of an accepted sign-up.
type SignupResponse struct {
	UserID           uuid.UUID `json:"user_id" format:"uuid"`
	VerificationSent bool      `json:"verification_sent"`
}

// LoginResponse is the body of a sign-in. The refresh token is in an HttpOnly
// cookie and not here.
type LoginResponse struct {
	User            user.User `json:"user"`
	AccessToken     string    `json:"access_token"`
	AccessExpiresAt time.Time `json:"access_expires_at"`
}

// RefreshResponse is the body of a refresh.
type RefreshResponse struct {
	AccessToken     string    `json:"access_token"`
	AccessExpiresAt time.Time `json:"access_expires_at"`
}
