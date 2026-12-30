package acl

import (
	"time"

	"github.com/google/uuid"
)

// Request DTOs --------------------------------------------------------

// CreateGroupRequest is POST /v1/admin/groups body. Name is required;
// description is optional (nil = no description).
type CreateGroupRequest struct {
	Name        string  `json:"name" minLength:"1" maxLength:"100"`
	Description *string `json:"description,omitempty" maxLength:"1000"`
}

// UpdateGroupRequest is PATCH /v1/admin/groups/{id} body. Both fields
// are optional pointer fields; nil = leave unchanged.
type UpdateGroupRequest struct {
	Name        *string `json:"name,omitempty" minLength:"1" maxLength:"100"`
	Description *string `json:"description,omitempty" maxLength:"1000"`
}

// AddGroupPermissionRequest is POST /v1/admin/groups/{id}/permissions body.
type AddGroupPermissionRequest struct {
	PermissionID uuid.UUID `json:"permission_id" format:"uuid"`
}

// AddGroupMemberRequest is POST /v1/admin/users/{user_id}/groups body.
type AddGroupMemberRequest struct {
	GroupID uuid.UUID `json:"group_id" format:"uuid"`
}

// Response DTOs -------------------------------------------------------

// GroupView is the wire shape of a group. Permissions is populated only
// on the detail endpoint, omitted from the list response.
type GroupView struct {
	ID          uuid.UUID `json:"id" format:"uuid"`
	Name        string    `json:"name"`
	Description *string   `json:"description"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
	Permissions []string  `json:"permissions,omitempty"`
}

// PermissionView is the wire shape of a permission catalog entry.
type PermissionView struct {
	ID          uuid.UUID `json:"id" format:"uuid"`
	Name        string    `json:"name"`
	Subject     string    `json:"subject"`
	Action      string    `json:"action"`
	Description *string   `json:"description"`
}

// UserView is the wire shape used by GET /v1/admin/users[?detail]. The
// Groups slice is populated on the detail endpoint only.
type UserView struct {
	ID            uuid.UUID `json:"id" format:"uuid"`
	Email         string    `json:"email"`
	Name          string    `json:"name"`
	EmailVerified bool      `json:"email_verified"`
	IsDisabled    bool      `json:"is_disabled"`
	CreatedAt     time.Time `json:"created_at"`
	Groups        []string  `json:"groups,omitempty"`
}
