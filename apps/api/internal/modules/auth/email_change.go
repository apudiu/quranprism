package auth

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/secret"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// ChangeEmail sends a link to the old and one to the new address (ACC-10). Until both were
// opened the old one stays. An old address that was never confirmed is not asked: it may be
// mistyped, and proves nothing.
func (s *Service) ChangeEmail(ctx context.Context, id uuid.UUID, password, newEmail string) error {
	newEmail = normaliseEmail(newEmail)
	if err := checkEmail("new_email", newEmail); err != nil {
		return err
	}
	account, err := s.checkPassword(ctx, id, password)
	if err != nil {
		return err
	}
	if account.Email == newEmail {
		return httperr.InvalidAs("same_email", "new_email", "this is your address already")
	}
	_, err = s.q.GetUserByEmail(ctx, newEmail)
	if err == nil {
		return user.ErrEmailTaken
	}
	if !db.IsNoRows(err) {
		return fmt.Errorf("auth: find address: %w", err)
	}
	oldToken, oldHash := secret.New()
	freshToken, freshHash := secret.New()
	var now sqlcdb.User
	err = db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		if now, err = lockWithPassword(ctx, q, account); err != nil {
			return err
		}
		p := sqlcdb.StartEmailChangeParams{
			UserID: id, NewEmail: newEmail, NewTokenHash: freshHash, ExpiresAt: time.Now().Add(emailChangeTTL),
		}
		if now.EmailVerifiedAt.Valid {
			p.OldTokenHash = &oldHash
		}
		if err := q.StartEmailChange(ctx, p); err != nil {
			return fmt.Errorf("auth: start email change: %w", err)
		}
		return nil
	})
	if err != nil {
		return err
	}
	language := user.UILanguage(now.UiLanguage)
	if now.EmailVerifiedAt.Valid {
		if err := s.post(ctx, oldAddressMail, language, now.Email, oldToken, newEmail); err != nil {
			return err
		}
	}
	return s.post(ctx, newAddressMail, language, newEmail, freshToken, "")
}

// PendingEmail is the address that waits to be confirmed.
func (s *Service) PendingEmail(ctx context.Context, id uuid.UUID) (string, error) {
	pending, err := s.q.GetPendingEmailChange(ctx, id)
	if db.IsNoRows(err) {
		return "", ErrNoEmailChange
	}
	if err != nil {
		return "", fmt.Errorf("auth: pending address: %w", err)
	}
	return pending, nil
}

// ResendEmailChange sends the links of a change that is under way again, to the sides that have
// not confirmed. They are new ones, for another 24 hours, since only hashes are stored. It
// needs no password: that was asked for when the change began, and the address stays the same.
func (s *Service) ResendEmailChange(ctx context.Context, id uuid.UUID) error {
	oldToken, oldHash := secret.New()
	freshToken, freshHash := secret.New()
	var account sqlcdb.User
	var change sqlcdb.RenewEmailChangeRow
	err := db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) (err error) {
		if account, err = q.LockUser(ctx, id); err != nil {
			return err
		}
		change, err = q.RenewEmailChange(ctx, sqlcdb.RenewEmailChangeParams{
			UserID: id, OldTokenHash: oldHash, NewTokenHash: freshHash, ExpiresAt: time.Now().Add(emailChangeTTL),
		})
		return err
	})
	if db.IsNoRows(err) {
		return ErrNoEmailChange
	}
	if err != nil {
		return fmt.Errorf("auth: renew email change: %w", err)
	}
	language := user.UILanguage(account.UiLanguage)
	if change.AsksOld {
		if err := s.post(ctx, oldAddressMail, language, account.Email, oldToken, change.NewEmail); err != nil {
			return err
		}
	}
	if change.AsksNew {
		return s.post(ctx, newAddressMail, language, change.NewEmail, freshToken, "")
	}
	return nil
}

// ConfirmEmailChange uses one of the two links and says whether the address has changed,
// which the second one does.
func (s *Service) ConfirmEmailChange(ctx context.Context, token string) (bool, error) {
	hash := secret.Hash(token)
	id, err := s.q.GetUserOfEmailChange(ctx, hash)
	if db.IsNoRows(err) {
		return false, ErrInvalidToken
	}
	if err != nil {
		return false, fmt.Errorf("auth: find email change: %w", err)
	}
	changed := false
	err = db.InTx(ctx, s.pool, func(q *sqlcdb.Queries) error {
		account, err := q.LockUser(ctx, id)
		if db.IsNoRows(err) || err == nil && account.IsDisabled {
			return ErrInvalidToken
		}
		if err != nil {
			return fmt.Errorf("auth: lock user: %w", err)
		}
		change, err := q.ConfirmEmailChange(ctx, hash)
		if db.IsNoRows(err) {
			return ErrInvalidToken
		}
		if err != nil {
			return fmt.Errorf("auth: confirm email change: %w", err)
		}
		if !change.Complete {
			return nil
		}
		err = q.ChangeUserEmail(ctx, sqlcdb.ChangeUserEmailParams{ID: id, Email: change.NewEmail})
		if db.IsUniqueViolation(err, "users_email_unique") {
			return user.ErrEmailTaken // somebody signed up with it meanwhile
		}
		if err != nil {
			return fmt.Errorf("auth: change email: %w", err)
		}
		changed = true
		// Links that went to the old address must not open the account any more.
		for _, end := range []func(context.Context, uuid.UUID) error{
			q.DeleteEmailChange, q.DeletePasswordResetTokens, q.DeleteEmailVerificationTokens,
		} {
			if err := end(ctx, id); err != nil {
				return fmt.Errorf("auth: finish email change: %w", err)
			}
		}
		return nil
	})
	return changed && err == nil, err
}

// CancelEmailChange makes the links of a change that is under way worthless.
func (s *Service) CancelEmailChange(ctx context.Context, id uuid.UUID) error {
	if err := s.q.DeleteEmailChange(ctx, id); err != nil {
		return fmt.Errorf("auth: cancel email change: %w", err)
	}
	return nil
}
