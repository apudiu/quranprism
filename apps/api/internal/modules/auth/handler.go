package auth

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// The cookie carries the refresh token. It is HttpOnly, and the browser sends it
// only below refreshCookiePath: every operation that reads it has to live there.
const (
	refreshCookieName = "qp_refresh"
	refreshCookiePath = "/v1/auth"
)

// Handler owns /v1/auth.
type Handler struct {
	cfg   *config.Config
	svc   *Service
	guard *httpmw.Guard
}

// NewHandler is the fx constructor.
func NewHandler(cfg *config.Config, svc *Service, guard *httpmw.Guard) *Handler {
	return &Handler{cfg: cfg, svc: svc, guard: guard}
}

var _ router.Registrar = (*Handler)(nil)

// Register satisfies router.Registrar.
func (h *Handler) Register(api huma.API) {
	post := func(id, path, summary string, status int) huma.Operation {
		return huma.Operation{
			OperationID: id, Method: http.MethodPost, Path: refreshCookiePath + path,
			Summary: summary, Tags: []string{"auth"}, DefaultStatus: status,
		}
	}
	const (
		ok       = http.StatusOK
		accepted = http.StatusAccepted
		empty    = http.StatusNoContent
	)
	g := h.guard
	huma.Register(api, g.Limited("signup", 5, time.Hour,
		post("sign-up", "/signup", "Create an account", accepted)), h.signup)
	huma.Register(api, g.Limited("verify_email", 10, time.Hour,
		post("verify-email", "/verify-email", "Confirm an email address", empty)), h.verifyEmail)
	huma.Register(api, g.Limited("resend_verify", 3, time.Hour,
		post("resend-verification", "/resend-verification", "Send the confirmation again", accepted)), h.resendVerification)
	huma.Register(api, g.Limited("login", lockoutThreshold, lockoutWindow,
		post("log-in", "/login", "Sign in", ok)), h.login)
	huma.Register(api, g.Limited("refresh", 60, time.Hour,
		post("refresh-session", "/refresh", "Get a new access token", ok)), h.refresh)
	huma.Register(api, post("log-out", "/logout", "Sign out", empty), h.logout)
	huma.Register(api, g.Limited("forgot_password", 3, time.Hour,
		post("forgot-password", "/forgot-password", "Send a link to choose a new password", accepted)), h.forgotPassword)
	huma.Register(api, g.Limited("reset_password", 10, time.Hour,
		post("reset-password", "/reset-password", "Choose a new password with the link", empty)), h.resetPassword)
	huma.Register(api, g.SignedIn(
		post("change-password", "/change-password", "Change the password", empty)), h.changePassword)
}

type signupInput struct{ Body SignupRequest }

type signupOutput struct{ Body SignupResponse }

func (h *Handler) signup(ctx context.Context, in *signupInput) (*signupOutput, error) {
	u, err := h.svc.Signup(ctx, in.Body)
	if err != nil {
		return nil, err
	}
	return &signupOutput{Body: SignupResponse{UserID: u.ID, VerificationSent: true}}, nil
}

type verifyEmailInput struct{ Body VerifyEmailRequest }

func (h *Handler) verifyEmail(ctx context.Context, in *verifyEmailInput) (*struct{}, error) {
	return nil, h.svc.VerifyEmail(ctx, in.Body.Token)
}

type resendVerificationInput struct{ Body ResendVerificationRequest }

func (h *Handler) resendVerification(ctx context.Context, in *resendVerificationInput) (*struct{}, error) {
	return nil, h.svc.ResendVerification(ctx, in.Body.Email)
}

type loginInput struct{ Body LoginRequest }

type loginOutput struct {
	SetCookie http.Cookie `header:"Set-Cookie"`
	Body      LoginResponse
}

func (h *Handler) login(ctx context.Context, in *loginInput) (*loginOutput, error) {
	client := httpmw.ClientFromContext(ctx)
	res, err := h.svc.Login(ctx, in.Body.Email, in.Body.Password, client.Addr(), client.UserAgent)
	if err != nil {
		return nil, err
	}
	return &loginOutput{
		SetCookie: h.refreshCookie(res.RefreshPlaintext, res.RefreshExpiresAt),
		Body: LoginResponse{
			User:            *res.User,
			AccessToken:     res.Access.Token,
			AccessExpiresAt: res.Access.ExpiresAt,
		},
	}, nil
}

// CookieInput is for operations that read the refresh token. It is exported because
// Huma does not look into embedded types that are not.
type CookieInput struct {
	Refresh string `cookie:"qp_refresh" doc:"The refresh token. The browser sends it."`
}

type refreshOutput struct {
	SetCookie http.Cookie `header:"Set-Cookie"`
	Body      RefreshResponse
}

func (h *Handler) refresh(ctx context.Context, in *CookieInput) (*refreshOutput, error) {
	client := httpmw.ClientFromContext(ctx)
	res, err := h.svc.Refresh(ctx, in.Refresh, client.Addr(), client.UserAgent)
	if err != nil {
		// Only a token that is refused ends the session. A failure of ours does not:
		// the browser keeps the cookie and tries again.
		if known, ok := errors.AsType[*httperr.E](err); !ok || known.Status != http.StatusUnauthorized {
			return nil, err
		}
		gone := h.expiredCookie()
		return nil, huma.ErrorWithHeaders(httperr.From(httperr.Unauthorized()), http.Header{"Set-Cookie": {gone.String()}})
	}
	return &refreshOutput{
		SetCookie: h.refreshCookie(res.RefreshPlaintext, res.RefreshExpiresAt),
		Body:      RefreshResponse{AccessToken: res.Access.Token, AccessExpiresAt: res.Access.ExpiresAt},
	}, nil
}

type logoutOutput struct {
	SetCookie http.Cookie `header:"Set-Cookie"`
}

func (h *Handler) logout(ctx context.Context, in *CookieInput) (*logoutOutput, error) {
	if err := h.svc.Logout(ctx, in.Refresh); err != nil {
		return nil, err
	}
	return &logoutOutput{SetCookie: h.expiredCookie()}, nil
}

type forgotPasswordInput struct{ Body ForgotPasswordRequest }

func (h *Handler) forgotPassword(ctx context.Context, in *forgotPasswordInput) (*struct{}, error) {
	return nil, h.svc.ForgotPassword(ctx, in.Body.Email)
}

type resetPasswordInput struct{ Body ResetPasswordRequest }

func (h *Handler) resetPassword(ctx context.Context, in *resetPasswordInput) (*struct{}, error) {
	return nil, h.svc.ResetPassword(ctx, in.Body.Token, in.Body.NewPassword)
}

type changePasswordInput struct {
	CookieInput
	Body ChangePasswordRequest
}

func (h *Handler) changePassword(ctx context.Context, in *changePasswordInput) (*struct{}, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	// The session of this browser stays; all others end.
	var keep uuid.UUID
	if in.Refresh != "" {
		if row, err := h.svc.lookupRefreshSession(ctx, in.Refresh); err == nil {
			keep = row.ID
		}
	}
	return nil, h.svc.ChangePassword(ctx, id, in.Body.CurrentPassword, in.Body.NewPassword, keep)
}

func (h *Handler) refreshCookie(value string, expires time.Time) http.Cookie {
	return http.Cookie{
		Name:     refreshCookieName,
		Value:    value,
		Path:     refreshCookiePath,
		Expires:  expires,
		MaxAge:   int(time.Until(expires).Seconds()),
		HttpOnly: true,
		Secure:   h.cfg.App.IsProduction(),
		SameSite: http.SameSiteLaxMode,
	}
}

func (h *Handler) expiredCookie() http.Cookie {
	c := h.refreshCookie("", time.Unix(1, 0))
	c.MaxAge = -1
	return c
}
