package user

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/acl"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

const (
	nameMaxLen      = 100
	avatarURLMaxLen = 2048
)

// Service is what handlers, middleware and other modules use of this module.
type Service struct {
	q   *sqlcdb.Queries
	acl *acl.Service
}

// NewService is the fx constructor.
func NewService(q *sqlcdb.Queries, aclSvc *acl.Service) *Service {
	return &Service{q: q, acl: aclSvc}
}

// CheckEnabled satisfies middleware.AccountChecker. A disabled account is refused even while
// its last access token is valid.
func (s *Service) CheckEnabled(ctx context.Context, id uuid.UUID) error {
	_, err := s.enabledAccount(ctx, id)
	return err
}

// CheckAccount satisfies middleware.AccountChecker: nil when the account may do more than
// a guest.
func (s *Service) CheckAccount(ctx context.Context, id uuid.UUID) error {
	verified, err := s.enabledAccount(ctx, id)
	if err == nil && !verified {
		return ErrEmailNotVerified
	}
	return err
}

func (s *Service) enabledAccount(ctx context.Context, id uuid.UUID) (verified bool, err error) {
	state, err := s.q.GetAccountState(ctx, id)
	switch {
	case db.IsNoRows(err):
		return false, httperr.Unauthorized()
	case err != nil:
		return false, fmt.Errorf("user: account state: %w", err)
	case state.IsDisabled:
		return false, ErrDisabled
	}
	return state.Verified, nil
}

// Me is the account of the caller with what they may do.
func (s *Service) Me(ctx context.Context, id uuid.UUID) (*Me, error) {
	row, err := s.q.GetUserByID(ctx, id)
	if db.IsNoRows(err) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("user: get: %w", err)
	}
	me := &Me{User: *FromRow(row)}
	if me.Groups, err = s.acl.ListGroupsForUser(ctx, id); err != nil {
		return nil, err
	}
	if me.Permissions, err = s.acl.ListPermissionsForUser(ctx, id); err != nil {
		return nil, err
	}
	pending, err := s.q.GetPendingEmailChange(ctx, id)
	if err != nil && !db.IsNoRows(err) {
		return nil, fmt.Errorf("user: pending email: %w", err)
	}
	if err == nil {
		me.PendingEmail = &pending
	}
	return me, nil
}

// CreateTx adds a user in the caller's transaction. The auth module has checked the
// address and hashed the password.
func (s *Service) CreateTx(ctx context.Context, q *sqlcdb.Queries, p sqlcdb.CreateUserParams) (*User, error) {
	name, err := cleanName(p.Name)
	if err != nil {
		return nil, err
	}
	p.Name = name
	if p.UiLanguage == "" {
		p.UiLanguage = string(DefaultUILanguage)
	}
	row, err := q.CreateUser(ctx, p)
	if db.IsUniqueViolation(err, "users_email_unique") {
		return nil, ErrEmailTaken
	}
	if err != nil {
		return nil, fmt.Errorf("user: create: %w", err)
	}
	return FromRow(row), nil
}

// UpdateProfile changes what is given and leaves the rest (ACC-6). Without a confirmed
// address that is the language alone: name and picture are seen by others.
func (s *Service) UpdateProfile(ctx context.Context, id uuid.UUID, in UpdateProfileRequest) (*User, error) {
	if in.Name != nil || in.AvatarURL != nil {
		if err := s.CheckAccount(ctx, id); err != nil {
			return nil, err
		}
	}
	p := sqlcdb.UpdateUserProfileParams{ID: id, UiLanguage: (*string)(in.UILanguage)}
	if in.Name != nil {
		name, err := cleanName(*in.Name)
		if err != nil {
			return nil, err
		}
		p.Name = &name
	}
	if in.AvatarURL != nil {
		avatar := strings.TrimSpace(*in.AvatarURL)
		if err := checkAvatarURL(avatar); err != nil {
			return nil, err
		}
		p.AvatarUrl = &avatar
	}
	row, err := s.q.UpdateUserProfile(ctx, p)
	if db.IsNoRows(err) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("user: update profile: %w", err)
	}
	return FromRow(row), nil
}

// StartDeletionGrace begins the 30 days of PRV-4. Signing in cancels it.
func (s *Service) StartDeletionGrace(ctx context.Context, id uuid.UUID) error {
	if err := s.q.StartUserDeletionGrace(ctx, id); err != nil {
		return fmt.Errorf("user: start deletion grace: %w", err)
	}
	return nil
}

func cleanName(s string) (string, error) {
	s = strings.TrimSpace(s)
	switch {
	case s == "":
		return "", httperr.Invalid("name", "a name is needed")
	case utf8.RuneCountInString(s) > nameMaxLen:
		return "", httperr.Invalid("name", fmt.Sprintf("a name has at most %d characters", nameMaxLen))
	case strings.ContainsFunc(s, unicode.IsControl):
		return "", httperr.Invalid("name", "a name is one line of text")
	}
	return s, nil
}

// checkAvatarURL lets only https through: the address is put into pages.
func checkAvatarURL(s string) error {
	if s == "" {
		return nil // removes the picture
	}
	u, err := url.Parse(s)
	if err != nil || u.Scheme != "https" || u.Host == "" || len(s) > avatarURLMaxLen {
		return httperr.Invalid("avatar_url", "this has to be an https address")
	}
	return nil
}
