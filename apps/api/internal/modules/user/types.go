// Package user holds who somebody is: identity, profile and state of the account.
// Passwords, sessions and tokens belong to the auth module.
package user

import (
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
)

// UILanguage is a language the interface is shown in (LOC-1), as a BCP 47 tag.
type UILanguage string

// DefaultUILanguage is what missing texts fall back to as well (LOC-7).
const DefaultUILanguage UILanguage = "en"

// UILanguages is the one list of the languages.
var UILanguages = []UILanguage{"en", "fr", "zh-Hans", "fa", "bn"}

// Schema satisfies huma.SchemaProvider.
func (UILanguage) Schema(huma.Registry) *huma.Schema {
	languages := make([]any, len(UILanguages))
	for i, l := range UILanguages {
		languages[i] = string(l)
	}
	s := &huma.Schema{
		Type: huma.TypeString, Enum: languages,
		Description: "The language of the interface and of emails.",
	}
	s.PrecomputeMessages()
	return s
}

// User is what the API tells about somebody. The password hash is not in it.
type User struct {
	ID              uuid.UUID  `json:"id" format:"uuid"`
	Email           string     `json:"email"`
	Name            string     `json:"name"`
	AvatarURL       *string    `json:"avatar_url,omitempty"`
	UILanguage      UILanguage `json:"ui_language"`
	EmailVerifiedAt *time.Time `json:"email_verified_at,omitempty" doc:"Absent until the address is confirmed. Until then the account can only do what a guest can."`
	CreatedAt       time.Time  `json:"created_at"`
}

// FromRow leaves out what must not leave the API.
func FromRow(r sqlcdb.User) *User {
	u := &User{
		ID:         r.ID,
		Email:      r.Email,
		Name:       r.Name,
		AvatarURL:  r.AvatarUrl,
		UILanguage: UILanguage(r.UiLanguage),
		CreatedAt:  r.CreatedAt,
	}
	u.EmailVerifiedAt = timeOrNil(r.EmailVerifiedAt)
	return u
}

func timeOrNil(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}

// Me is what a signed-in user gets to know about their own account.
type Me struct {
	User
	Groups       []string `json:"groups" doc:"For display. Decide by permissions, never by the name of a group."`
	Permissions  []string `json:"permissions" doc:"What the user may do, as resource:action. The API checks it again on every request."`
	PendingEmail *string  `json:"pending_email,omitempty" doc:"An address that waits to be confirmed on both sides."`
}
