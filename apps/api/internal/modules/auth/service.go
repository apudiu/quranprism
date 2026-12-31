// Package auth covers how somebody gets into their account: sign-up and confirming the
// address (ACC-1, ACC-2), sign-in and sessions (ACC-5, ACC-9), a new password (ACC-3) and
// a new address (ACC-10). Who somebody is belongs to the user module.
package auth

import (
	"context"
	"fmt"
	"log/slog"
	"net/mail"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/secret"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

const (
	verificationTTL = 24 * time.Hour
	resetTTL        = time.Hour // at most an hour (ACC-3)
	emailChangeTTL  = 24 * time.Hour

	emailMaxLen = 254 // RFC 5321
)

// Service holds the rules. It keeps no state, except for the mails on their way.
type Service struct {
	cfg     *config.Config
	pool    *pgxpool.Pool
	q       *sqlcdb.Queries
	users   *user.Service
	jwt     *jwt.Service
	mail    *mailer.Outbox
	jobs    *queue.Client
	returns Returns
	log     *slog.Logger
}

// NewService is the fx constructor.
func NewService(
	cfg *config.Config, pool *pgxpool.Pool, q *sqlcdb.Queries, users *user.Service,
	jwtSvc *jwt.Service, mail *mailer.Outbox, jobs *queue.Client, returns Returns, log *slog.Logger,
) *Service {
	return &Service{cfg: cfg, pool: pool, q: q, users: users, jwt: jwtSvc, mail: mail, jobs: jobs, returns: returns, log: log.With("module", "auth")}
}

// signUpConsents is what the one box at sign-up stands for (PRV-18, S13). None of it is a
// consent to keep listening data, which is asked for separately (PRV-20).
var signUpConsents = []string{"terms", "privacy", "minimum_age"}

// Signup creates an account that waits for its address to be confirmed.
func (s *Service) Signup(ctx context.Context, req SignupRequest) (*user.User, error) {
	if !req.ToSAccepted {
		return nil, httperr.InvalidAs("terms_not_accepted", "tos_accepted", "the terms must be accepted")
	}
	email := normaliseEmail(req.Email)
	if err := checkEmail("email", email); err != nil {
		return nil, err
	}
	if err := checkNewPassword("password", req.Password); err != nil {
		return nil, err
	}
	hash, err := HashPassword(req.Password)
	if err != nil {
		return nil, err
	}

	var created *user.User
	var token string
	err = db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		var err error
		created, err = s.users.CreateTx(ctx, q, sqlcdb.CreateUserParams{
			Email: email, Name: req.Name, PasswordHash: hash, UiLanguage: string(req.UILanguage),
		})
		if err != nil {
			return err
		}
		if err := q.RecordConsents(ctx, sqlcdb.RecordConsentsParams{
			UserID: created.ID, Kinds: signUpConsents, Version: req.TermsVersion,
		}); err != nil {
			return fmt.Errorf("auth: record consents: %w", err)
		}
		token, err = newVerification(ctx, q, created.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return created, s.post(ctx, verificationMail, created.UILanguage, created.Email, token, "")
}

func (s *Service) post(ctx context.Context, kind mailKind, language user.UILanguage, to, token, newEmail string) error {
	m, err := s.letter(kind, string(language), to, token, newEmail)
	if err != nil {
		return err
	}
	s.mail.Send(ctx, m)
	return nil
}

// VerifyEmail uses the link of a verification mail.
func (s *Service) VerifyEmail(ctx context.Context, token string) error {
	return db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		id, err := q.ConsumeEmailVerificationToken(ctx, secret.Hash(token))
		if db.IsNoRows(err) {
			return ErrInvalidToken
		}
		if err != nil {
			return fmt.Errorf("auth: use verification token: %w", err)
		}
		if err := q.MarkUserEmailVerified(ctx, id); err != nil {
			return fmt.Errorf("auth: mark verified: %w", err)
		}
		return nil
	})
}

func newVerification(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) (string, error) {
	token, hash := secret.New()
	if err := q.CreateEmailVerificationToken(ctx, sqlcdb.CreateEmailVerificationTokenParams{
		UserID: id, TokenHash: hash, ExpiresAt: time.Now().Add(verificationTTL),
	}); err != nil {
		return "", fmt.Errorf("auth: create verification token: %w", err)
	}
	return token, nil
}

// ResetPassword uses the link of a reset mail and ends every session. Whoever has the link
// reads the mailbox, so the address is confirmed with it and a lockout is over.
func (s *Service) ResetPassword(ctx context.Context, token, password string) error {
	if err := checkNewPassword("new_password", password); err != nil {
		return err
	}
	tokenHash := secret.Hash(token)
	id, err := s.q.GetUserOfPasswordResetToken(ctx, tokenHash)
	if db.IsNoRows(err) {
		return ErrInvalidToken
	}
	if err != nil {
		return fmt.Errorf("auth: find reset token: %w", err)
	}
	hash, err := HashPassword(password)
	if err != nil {
		return err
	}
	return db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		account, err := q.LockUser(ctx, id)
		if err == nil {
			_, err = q.ConsumePasswordResetToken(ctx, tokenHash)
		}
		if db.IsNoRows(err) {
			return ErrInvalidToken
		}
		if err != nil {
			return fmt.Errorf("auth: use reset token: %w", err)
		}
		if err := setPassword(ctx, q, id, hash); err != nil {
			return err
		}
		if err := q.MarkUserEmailVerified(ctx, id); err != nil {
			return fmt.Errorf("auth: mark verified: %w", err)
		}
		if _, err := q.RecordLoginAttempt(ctx, sqlcdb.RecordLoginAttemptParams{Email: account.Email, Succeeded: true}); err != nil {
			return fmt.Errorf("auth: end lockout: %w", err)
		}
		if err := q.RevokeAllRefreshSessionsForUser(ctx, id); err != nil {
			return fmt.Errorf("auth: end sessions: %w", err)
		}
		return nil
	})
}

// ChangePassword keeps the session that refresh belongs to and ends all others.
func (s *Service) ChangePassword(ctx context.Context, id uuid.UUID, current, password, refresh string) error {
	if err := checkNewPassword("new_password", password); err != nil {
		return err
	}
	account, err := s.checkPassword(ctx, id, current)
	if err != nil {
		return err
	}
	hash, err := HashPassword(password)
	if err != nil {
		return err
	}
	return db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		if _, err := lockWithPassword(ctx, q, account); err != nil {
			return err
		}
		if err := setPassword(ctx, q, id, hash); err != nil {
			return err
		}
		keep, err := sessionFamily(ctx, q, id, refresh)
		if err != nil {
			return err
		}
		if err := q.RevokeOtherSessionFamilies(ctx, sqlcdb.RevokeOtherSessionFamiliesParams{UserID: id, FamilyID: keep}); err != nil {
			return fmt.Errorf("auth: end other sessions: %w", err)
		}
		return nil
	})
}

// Shown is an account whose password was typed a moment ago.
type Shown struct{ account *sqlcdb.User }

// CheckPassword is for other modules that do something for which a session is not enough.
func (s *Service) CheckPassword(ctx context.Context, id uuid.UUID, password string) (Shown, error) {
	account, err := s.checkPassword(ctx, id, password)
	return Shown{account}, err
}

// Lock locks the user for the transaction, and refuses when the account was disabled, is
// leaving or has another password since it was checked.
func (p Shown) Lock(ctx context.Context, q *sqlcdb.Queries) (sqlcdb.User, error) {
	return lockWithPassword(ctx, q, p.account)
}

// checkPassword is for a signed-in user who does something that a found phone must not do.
func (s *Service) checkPassword(ctx context.Context, id uuid.UUID, password string) (*sqlcdb.User, error) {
	account, err := s.q.GetUserByID(ctx, id)
	if db.IsNoRows(err) {
		return nil, httperr.Unauthorized()
	}
	if err != nil {
		return nil, fmt.Errorf("auth: find account: %w", err)
	}
	ok, err := VerifyPassword(password, account.PasswordHash)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrPasswordMismatch
	}
	return &account, nil
}

// lockWithPassword locks the user for the transaction. The password was checked before, since
// that takes long; under the lock it only has to be the same one still.
func lockWithPassword(ctx context.Context, q *sqlcdb.Queries, checked *sqlcdb.User) (sqlcdb.User, error) {
	now, err := q.LockUser(ctx, checked.ID)
	if err != nil {
		return now, fmt.Errorf("auth: lock user: %w", err)
	}
	if now.IsDisabled {
		return now, user.ErrDisabled
	}
	if now.DeletionRequestedAt.Valid {
		return now, httperr.Unauthorized() // the sessions have ended meanwhile
	}
	if now.PasswordHash != checked.PasswordHash {
		return now, ErrPasswordMismatch // somebody else was faster
	}
	return now, nil
}

// setPassword also ends what the old password may have started: other reset links and a
// change of the address.
func setPassword(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID, hash string) error {
	if err := q.UpdateUserPassword(ctx, sqlcdb.UpdateUserPasswordParams{ID: id, PasswordHash: hash}); err != nil {
		return fmt.Errorf("auth: set password: %w", err)
	}
	if err := q.DeletePasswordResetTokens(ctx, id); err != nil {
		return fmt.Errorf("auth: delete reset tokens: %w", err)
	}
	if err := q.DeleteEmailChange(ctx, id); err != nil {
		return fmt.Errorf("auth: delete email change: %w", err)
	}
	return nil
}

func normaliseEmail(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// checkEmail takes a bare address only: ParseAddress also reads "Name <a@b.c>".
func checkEmail(field, s string) error {
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s || len(s) > emailMaxLen {
		return httperr.InvalidAs("invalid_email", field, "this is not an email address")
	}
	return nil
}
