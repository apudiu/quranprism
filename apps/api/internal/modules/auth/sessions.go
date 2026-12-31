package auth

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/platform/secret"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

const (
	userAgentMaxLen = 300
	refreshTimeout  = 10 * time.Second
)

// Session is what a browser gets at a sign-in or a refresh.
type Session struct {
	Access           jwt.Issued
	RefreshToken     string
	RefreshExpiresAt time.Time
	// DeletionCancelled: this sign-in has stopped the deletion of the account (PRV-4).
	DeletionCancelled bool
}

// Returns hears of somebody who has stopped the deletion of their account, in the transaction
// that does it. The privacy module tells them by mail.
type Returns interface {
	Returned(ctx context.Context, tx db.Tx, id uuid.UUID) error
}

// Login checks the password and begins a session. It works before the address is
// confirmed: such an account may do what a guest may (ACC-2). It cancels a deletion that
// was asked for (PRV-4).
func (s *Service) Login(ctx context.Context, email, password, userAgent string) (*user.User, *Session, error) {
	email = normaliseEmail(email)
	if checkEmail("email", email) != nil {
		return nil, nil, ErrInvalidCredentials // nobody can have it, so it is not counted
	}
	attempt, err := s.beginAttempt(ctx, email)
	if err != nil {
		return nil, nil, err
	}
	account, err := s.q.GetUserByEmail(ctx, email)
	if err != nil && !db.IsNoRows(err) {
		return nil, nil, fmt.Errorf("auth: find account: %w", err)
	}
	known := err == nil
	if !known {
		account.PasswordHash = hashOfNobody
	}
	ok, err := VerifyPassword(password, account.PasswordHash)
	if err != nil {
		return nil, nil, err
	}
	if !ok || !known {
		return nil, nil, ErrInvalidCredentials
	}
	if err := s.q.MarkLoginAttemptSucceeded(ctx, attempt); err != nil {
		return nil, nil, fmt.Errorf("auth: mark attempt: %w", err)
	}

	var session *Session
	err = db.InTx(ctx, s.pool, func(tx db.Tx) error {
		// Whoever is being erased is waited for, and is gone then: a sign-in stops the deletion
		// as a whole or comes too late as a whole.
		q := tx.Queries
		now, err := q.LockUser(ctx, account.ID)
		if db.IsNoRows(err) || err == nil && now.PasswordHash != account.PasswordHash {
			return ErrInvalidCredentials // changed since it was checked
		}
		if err != nil {
			return fmt.Errorf("auth: lock user: %w", err)
		}
		if now.IsDisabled {
			return user.ErrDisabled // told only to who knows the password (ACC-7)
		}
		if now.DeletionRequestedAt.Valid {
			if err := q.CancelUserDeletionGrace(ctx, account.ID); err != nil {
				return fmt.Errorf("auth: cancel deletion: %w", err)
			}
			if err := s.returns.Returned(ctx, tx, account.ID); err != nil {
				return err
			}
		}
		if session, err = s.newSession(ctx, q, account.ID, uuid.New(), userAgent); err != nil {
			return err
		}
		session.DeletionCancelled = now.DeletionRequestedAt.Valid
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	return user.FromRow(account), session, nil
}

// Refresh exchanges a refresh token for the next one (ACC-5). The old one may be shown
// again for a short time, in case the answer was lost. After that it is a copy in the
// wrong hands, on one side or the other, and the whole family ends.
func (s *Service) Refresh(ctx context.Context, token, userAgent string) (*Session, error) {
	// Who closes the sending side of the connection ends the context of the request and
	// can still read the answer. A stolen token must not get past the end of its family
	// that way.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), refreshTimeout)
	defer cancel()

	hash := secret.Hash(token)
	found, err := s.q.GetRefreshSession(ctx, hash)
	if db.IsNoRows(err) {
		return nil, httperr.Unauthorized()
	}
	if err != nil {
		return nil, fmt.Errorf("auth: find session: %w", err)
	}

	var session *Session
	err = db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		// With the lock, and only then, the session is as it stays.
		account, err := q.LockUser(ctx, found.UserID)
		if err != nil {
			return fmt.Errorf("auth: lock user: %w", err)
		}
		row, err := q.GetRefreshSession(ctx, hash)
		if err != nil {
			return fmt.Errorf("auth: read session: %w", err)
		}
		if row.Ended {
			return nil
		}
		if row.Reused || account.IsDisabled || account.DeletionRequestedAt.Valid {
			if row.Reused {
				s.log.WarnContext(ctx, "an old refresh token was used again; the session is ended", "user_id", row.UserID, "family_id", row.FamilyID)
			}
			// No error here: it would take the end of the family back.
			if err := q.RevokeSessionFamily(ctx, row.FamilyID); err != nil {
				return fmt.Errorf("auth: end session: %w", err)
			}
			return nil
		}
		if err := q.RotateRefreshSession(ctx, row.ID); err != nil {
			return fmt.Errorf("auth: rotate session: %w", err)
		}
		session, err = s.newSession(ctx, q, row.UserID, row.FamilyID, userAgent)
		return err
	})
	if db.IsNoRows(err) || err == nil && session == nil {
		return nil, httperr.Unauthorized()
	}
	if err != nil {
		return nil, err
	}
	return session, nil
}

// Logout ends the session of a token. For one that is not known there is nothing to do.
func (s *Service) Logout(ctx context.Context, token string) error {
	found, err := s.q.GetRefreshSession(ctx, secret.Hash(token))
	if db.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("auth: find session: %w", err)
	}
	return s.endSessions(ctx, found.UserID, func(q *sqlcdb.Queries) error {
		return q.RevokeSessionFamily(ctx, found.FamilyID)
	})
}

// LogoutEverywhere ends every session. An access token that is out works until it ends,
// at most 15 minutes later.
func (s *Service) LogoutEverywhere(ctx context.Context, id uuid.UUID) error {
	return s.endSessions(ctx, id, func(q *sqlcdb.Queries) error {
		return q.RevokeAllRefreshSessionsForUser(ctx, id)
	})
}

func (s *Service) endSessions(ctx context.Context, id uuid.UUID, end func(*sqlcdb.Queries) error) error {
	return db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		if _, err := q.LockUser(ctx, id); err != nil && !db.IsNoRows(err) {
			return fmt.Errorf("auth: lock user: %w", err)
		}
		if err := end(q); err != nil {
			return fmt.Errorf("auth: end sessions: %w", err)
		}
		return nil
	})
}

// newSession adds a token to a family. The caller holds the lock on the user.
func (s *Service) newSession(ctx context.Context, q *sqlcdb.Queries, id, family uuid.UUID, userAgent string) (*Session, error) {
	token, hash := secret.New()
	expires := time.Now().Add(s.cfg.JWT.RefreshTTL)
	if err := q.CreateRefreshSession(ctx, sqlcdb.CreateRefreshSessionParams{
		UserID: id, FamilyID: family, TokenHash: hash, UserAgent: cleanUserAgent(userAgent), ExpiresAt: expires,
	}); err != nil {
		return nil, fmt.Errorf("auth: create session: %w", err)
	}
	access, err := s.jwt.Sign(id.String())
	if err != nil {
		return nil, err
	}
	return &Session{Access: access, RefreshToken: token, RefreshExpiresAt: expires}, nil
}

// LeaveTx ends what is open for somebody who has asked for their account to be deleted: every
// session, and a change of the address. The caller holds the lock on the user.
func (s *Service) LeaveTx(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) error {
	for _, end := range []func(context.Context, uuid.UUID) error{q.RevokeAllRefreshSessionsForUser, q.DeleteEmailChange} {
		if err := end(ctx, id); err != nil {
			return fmt.Errorf("auth: leave: %w", err)
		}
	}
	return nil
}

// sessionFamily is the family of a token of this user, or none.
func sessionFamily(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID, token string) (uuid.UUID, error) {
	row, err := q.GetRefreshSession(ctx, secret.Hash(token))
	if db.IsNoRows(err) || err == nil && (row.Ended || row.UserID != id) {
		return uuid.Nil, nil
	}
	if err != nil {
		return uuid.Nil, fmt.Errorf("auth: find session: %w", err)
	}
	return row.FamilyID, nil
}

// cleanUserAgent makes of what a client sent something that the database takes.
func cleanUserAgent(s string) *string {
	if len(s) > userAgentMaxLen {
		s = s[:userAgentMaxLen]
	}
	if s = strings.ToValidUTF8(s, ""); s == "" {
		return nil
	}
	return &s
}
