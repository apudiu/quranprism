package auth

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/apudiu/quranprism/api/internal/platform/config"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// The cookie carries the refresh token. It is HttpOnly, and the browser sends it
// only below refreshCookiePath: every operation that reads it has to live there.
const (
	refreshCookieName = "qp_refresh"
	refreshCookiePath = "/v1/auth"
)

// How often a mailbox gets the same mail because somebody asked for it. They count whether or not
// the address has an account, so a refusal says nothing about it.
var (
	verificationLimit = httpmw.NewPersonLimit("resend_verify_email", 5, time.Hour)
	resetLimit        = httpmw.NewPersonLimit("forgot_password_email", 5, time.Hour)
	emailChangeLimit  = httpmw.NewPersonLimit("resend_email_change", 5, time.Hour)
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
	// Many people share one address: a mosque, a family, a whole mobile network. So these
	// limits only stop floods. Single accounts are kept safe by the lockout (ACC-9), and
	// mailboxes by the limits above.
	huma.Register(api, g.Limited("signup", 20, time.Hour,
		post("sign-up", "/signup", "Create an account", accepted)), h.signup)
	huma.Register(api, g.Limited("verify_email", 60, time.Hour,
		post("verify-email", "/verify-email", "Confirm an email address", empty)), h.verifyEmail)
	huma.Register(api, g.Limited("resend_verify", 30, time.Hour,
		post("resend-verification", "/resend-verification", "Send the confirmation again", accepted)), h.resendVerification)
	huma.Register(api, g.Limited("login", 100, 15*time.Minute,
		post("log-in", "/login", "Sign in", ok)), h.login)
	huma.Register(api, g.Limited("refresh", 1000, time.Hour,
		post("refresh-session", "/refresh", "Get a new access token", ok)), h.refresh)
	huma.Register(api, post("log-out", "/logout", "Sign out", empty), h.logout)
	huma.Register(api, g.Active(
		post("log-out-everywhere", "/logout-everywhere", "Sign out on every device", empty)), h.logoutEverywhere)
	huma.Register(api, g.Limited("forgot_password", 30, time.Hour,
		post("forgot-password", "/forgot-password", "Send a link to choose a new password", accepted)), h.forgotPassword)
	huma.Register(api, g.Limited("reset_password", 20, time.Hour,
		post("reset-password", "/reset-password", "Choose a new password with the link", empty)), h.resetPassword)
	huma.Register(api, g.Limited("change_password", 20, time.Hour, g.Active(
		post("change-password", "/change-password", "Change the password", empty))), h.changePassword)
	huma.Register(api, g.Limited("change_email", 10, time.Hour, g.Active(
		post("change-email", "/change-email", "Ask for another email address", accepted))), h.changeEmail)
	huma.Register(api, g.Limited("confirm_email_change", 60, time.Hour,
		post("confirm-email-change", "/confirm-email-change", "Confirm a new email address, from the old or the new one", ok)), h.confirmEmailChange)
	huma.Register(api, g.Active(
		post("resend-email-change", "/resend-email-change", "Send the links of a change of the address again", accepted)), h.resendEmailChange)
	huma.Register(api, g.Active(
		post("cancel-email-change", "/cancel-email-change", "Keep the old email address", empty)), h.cancelEmailChange)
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
	if err := h.guard.Allow(ctx, verificationLimit, normaliseEmail(in.Body.Email)); err != nil {
		return nil, err
	}
	return nil, h.svc.ResendVerification(ctx, in.Body.Email)
}

type loginInput struct{ Body LoginRequest }

type loginOutput struct {
	SetCookie http.Cookie `header:"Set-Cookie"`
	Body      LoginResponse
}

func (h *Handler) login(ctx context.Context, in *loginInput) (*loginOutput, error) {
	u, session, err := h.svc.Login(ctx, in.Body.Email, in.Body.Password, httpmw.ClientFromContext(ctx).UserAgent)
	if err != nil {
		return nil, err
	}
	return &loginOutput{
		SetCookie: h.refreshCookie(session.RefreshToken, session.RefreshExpiresAt),
		Body: LoginResponse{
			User: *u, AccessToken: session.Access.Token, AccessExpiresAt: session.Access.ExpiresAt,
			DeletionCancelled: session.DeletionCancelled,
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
	res, err := h.svc.Refresh(ctx, in.Refresh, httpmw.ClientFromContext(ctx).UserAgent)
	if err != nil {
		// The cookie stays, also when it was refused: this answer may be late, and the
		// browser may hold the cookie of a newer sign-in by now, which it would delete.
		return nil, err
	}
	return &refreshOutput{
		SetCookie: h.refreshCookie(res.RefreshToken, res.RefreshExpiresAt),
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

func (h *Handler) logoutEverywhere(ctx context.Context, _ *struct{}) (*logoutOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.svc.LogoutEverywhere(ctx, id); err != nil {
		return nil, err
	}
	return &logoutOutput{SetCookie: h.expiredCookie()}, nil
}

type forgotPasswordInput struct{ Body ForgotPasswordRequest }

func (h *Handler) forgotPassword(ctx context.Context, in *forgotPasswordInput) (*struct{}, error) {
	if err := h.guard.Allow(ctx, resetLimit, normaliseEmail(in.Body.Email)); err != nil {
		return nil, err
	}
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
	return nil, h.svc.ChangePassword(ctx, id, in.Body.CurrentPassword, in.Body.NewPassword, in.Refresh)
}

type changeEmailInput struct{ Body ChangeEmailRequest }

func (h *Handler) changeEmail(ctx context.Context, in *changeEmailInput) (*struct{}, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.ChangeEmail(ctx, id, in.Body.CurrentPassword, in.Body.NewEmail)
}

type confirmEmailChangeInput struct{ Body ConfirmEmailChangeRequest }

type confirmEmailChangeOutput struct{ Body ConfirmEmailChangeResponse }

func (h *Handler) confirmEmailChange(ctx context.Context, in *confirmEmailChangeInput) (*confirmEmailChangeOutput, error) {
	changed, err := h.svc.ConfirmEmailChange(ctx, in.Body.Token)
	if err != nil {
		return nil, err
	}
	return &confirmEmailChangeOutput{Body: ConfirmEmailChangeResponse{Changed: changed}}, nil
}

// resendEmailChange counts for the new address: that is the one that may belong to a stranger.
func (h *Handler) resendEmailChange(ctx context.Context, _ *struct{}) (*struct{}, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	pending, err := h.svc.PendingEmail(ctx, id)
	if err != nil {
		return nil, err
	}
	if err := h.guard.Allow(ctx, emailChangeLimit, pending); err != nil {
		return nil, err
	}
	return nil, h.svc.ResendEmailChange(ctx, id)
}

func (h *Handler) cancelEmailChange(ctx context.Context, _ *struct{}) (*struct{}, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.CancelEmailChange(ctx, id)
}

func (h *Handler) refreshCookie(value string, expires time.Time) http.Cookie {
	return refreshCookie(h.cfg, value, expires)
}

func refreshCookie(cfg *config.Config, value string, expires time.Time) http.Cookie {
	return http.Cookie{
		Name:     refreshCookieName,
		Value:    value,
		Path:     refreshCookiePath,
		Expires:  expires,
		MaxAge:   int(time.Until(expires).Seconds()),
		HttpOnly: true,
		Secure:   !cfg.App.IsDevelopment(),
		SameSite: http.SameSiteLaxMode,
	}
}

func (h *Handler) expiredCookie() http.Cookie { return ExpiredCookie(h.cfg) }

// ExpiredCookie makes a browser forget its session.
func ExpiredCookie(cfg *config.Config) http.Cookie {
	c := refreshCookie(cfg, "", time.Unix(1, 0))
	c.MaxAge = -1
	return c
}
