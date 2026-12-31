package acl

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/modules/audit"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/param"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Handler owns /v1/admin: groups, permissions, memberships and the list of users.
type Handler struct {
	svc   *Service
	guard *httpmw.Guard
}

// NewHandler is the fx constructor.
func NewHandler(svc *Service, guard *httpmw.Guard) *Handler {
	return &Handler{svc: svc, guard: guard}
}

var _ router.Registrar = (*Handler)(nil)

// Register satisfies router.Registrar.
func (h *Handler) Register(api huma.API) {
	op := func(permission, id, method, path, summary string, status int) huma.Operation {
		return h.guard.Permission(permission, huma.Operation{
			OperationID: id, Method: method, Path: "/v1/admin" + path,
			Summary: summary, Tags: []string{"admin"}, DefaultStatus: status,
		})
	}
	const (
		get, post, patch, del = http.MethodGet, http.MethodPost, http.MethodPatch, http.MethodDelete
		ok, created, empty    = http.StatusOK, http.StatusCreated, http.StatusNoContent
	)
	huma.Register(api, op("group:view", "list-groups", get, "/groups", "List groups", ok), h.listGroups)
	huma.Register(api, op("group:create", "create-group", post, "/groups", "Create a group", created), h.createGroup)
	huma.Register(api, op("group:view", "get-group", get, "/groups/{id}", "One group with its permissions", ok), h.getGroup)
	huma.Register(api, op("group:update", "update-group", patch, "/groups/{id}", "Change a group", ok), h.updateGroup)
	huma.Register(api, op("group:delete", "delete-group", del, "/groups/{id}", "Delete a group", empty), h.deleteGroup)

	huma.Register(api, op("group:update", "add-group-permission", post, "/groups/{id}/permissions",
		"Give a permission to a group", empty), h.addGroupPermission)
	huma.Register(api, op("group:update", "remove-group-permission", del, "/groups/{id}/permissions/{permission_id}",
		"Take a permission from a group", empty), h.removeGroupPermission)
	huma.Register(api, op("group:update", "add-user-to-group", post, "/users/{user_id}/groups",
		"Add a user to a group", empty), h.addUserToGroup)
	huma.Register(api, op("group:update", "remove-user-from-group", del, "/users/{user_id}/groups/{group_id}",
		"Remove a user from a group", empty), h.removeUserFromGroup)

	huma.Register(api, op("permission:view", "list-permissions", get, "/permissions", "List permissions", ok), h.listPermissions)
	huma.Register(api, op("permission:view", "get-permission", get, "/permissions/{id}", "One permission", ok), h.getPermission)
	huma.Register(api, op("user:view", "list-users", get, "/users", "List users", ok), h.listUsers)
	huma.Register(api, op("user:view", "get-user", get, "/users/{id}", "One user with their groups", ok), h.getUser)
	huma.Register(api, op("user:disable", "disable-user", post, "/users/{id}/disable",
		"Bar a user from their account and sign them out", empty), h.disableUser)
	huma.Register(api, op("user:disable", "enable-user", post, "/users/{id}/enable",
		"Let a disabled user in again", empty), h.enableUser)
}

// IDInput is exported because Huma does not look into embedded types that are not.
type IDInput struct {
	ID uuid.UUID `path:"id" format:"uuid"`
}

// Groups --------------------------------------------------------------

type listInput struct{ pagination.Query }

type groupsOutput struct{ Body pagination.Page[GroupView] }

func (h *Handler) listGroups(ctx context.Context, in *listInput) (*groupsOutput, error) {
	items, total, err := h.svc.ListGroups(ctx, in.Limit, in.Offset)
	if err != nil {
		return nil, err
	}
	return &groupsOutput{Body: pagination.Of(in.Query, items, total)}, nil
}

type groupOutput struct{ Body GroupView }

type createGroupInput struct{ Body CreateGroupRequest }

func (h *Handler) createGroup(ctx context.Context, in *createGroupInput) (*groupOutput, error) {
	who, err := audit.ActorFrom(ctx)
	if err != nil {
		return nil, err
	}
	view, err := h.svc.CreateGroup(ctx, who, in.Body)
	if err != nil {
		return nil, err
	}
	return &groupOutput{Body: *view}, nil
}

func (h *Handler) getGroup(ctx context.Context, in *IDInput) (*groupOutput, error) {
	view, err := h.svc.GetGroup(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	return &groupOutput{Body: *view}, nil
}

type updateGroupInput struct {
	IDInput
	Body UpdateGroupRequest
}

func (h *Handler) updateGroup(ctx context.Context, in *updateGroupInput) (*groupOutput, error) {
	who, err := audit.ActorFrom(ctx)
	if err != nil {
		return nil, err
	}
	view, err := h.svc.UpdateGroup(ctx, who, in.ID, in.Body)
	if err != nil {
		return nil, err
	}
	return &groupOutput{Body: *view}, nil
}

func (h *Handler) deleteGroup(ctx context.Context, in *IDInput) (*struct{}, error) {
	who, err := audit.ActorFrom(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.DeleteGroup(ctx, who, in.ID)
}

// Permissions of a group ----------------------------------------------

type addGroupPermissionInput struct {
	IDInput
	Body AddGroupPermissionRequest
}

func (h *Handler) addGroupPermission(ctx context.Context, in *addGroupPermissionInput) (*struct{}, error) {
	who, err := audit.ActorFrom(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.AddGroupPermission(ctx, who, in.ID, in.Body.PermissionID)
}

type removeGroupPermissionInput struct {
	IDInput
	PermissionID uuid.UUID `path:"permission_id" format:"uuid"`
}

func (h *Handler) removeGroupPermission(ctx context.Context, in *removeGroupPermissionInput) (*struct{}, error) {
	who, err := audit.ActorFrom(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.RemoveGroupPermission(ctx, who, in.ID, in.PermissionID)
}

// Memberships ---------------------------------------------------------

type addUserToGroupInput struct {
	UserID uuid.UUID `path:"user_id" format:"uuid"`
	Body   AddGroupMemberRequest
}

func (h *Handler) addUserToGroup(ctx context.Context, in *addUserToGroupInput) (*struct{}, error) {
	who, err := audit.ActorFrom(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.AddUserToGroup(ctx, who, in.UserID, in.Body.GroupID)
}

type removeUserFromGroupInput struct {
	UserID  uuid.UUID `path:"user_id" format:"uuid"`
	GroupID uuid.UUID `path:"group_id" format:"uuid"`
}

func (h *Handler) removeUserFromGroup(ctx context.Context, in *removeUserFromGroupInput) (*struct{}, error) {
	who, err := audit.ActorFrom(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.RemoveUserFromGroup(ctx, who, in.UserID, in.GroupID)
}

// Permissions ---------------------------------------------------------

type permissionsOutput struct {
	Body pagination.Page[PermissionView]
}

func (h *Handler) listPermissions(ctx context.Context, in *listInput) (*permissionsOutput, error) {
	items, total, err := h.svc.ListPermissions(ctx, in.Limit, in.Offset)
	if err != nil {
		return nil, err
	}
	return &permissionsOutput{Body: pagination.Of(in.Query, items, total)}, nil
}

type permissionOutput struct{ Body PermissionView }

func (h *Handler) getPermission(ctx context.Context, in *IDInput) (*permissionOutput, error) {
	view, err := h.svc.GetPermission(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	return &permissionOutput{Body: *view}, nil
}

// Users ---------------------------------------------------------------

type listUsersInput struct {
	pagination.Query
	Email   string   `query:"email" doc:"Only addresses that contain this text."`
	GroupID param.ID `query:"group_id" format:"uuid" doc:"Only members of this group."`
}

type usersOutput struct{ Body pagination.Page[UserView] }

func (h *Handler) listUsers(ctx context.Context, in *listUsersInput) (*usersOutput, error) {
	var like *string
	if in.Email != "" {
		like = &in.Email
	}
	items, total, err := h.svc.ListUsers(ctx, in.Limit, in.Offset, like, in.GroupID.Ptr())
	if err != nil {
		return nil, err
	}
	return &usersOutput{Body: pagination.Of(in.Query, items, total)}, nil
}

type adminUserOutput struct{ Body UserView }

func (h *Handler) getUser(ctx context.Context, in *IDInput) (*adminUserOutput, error) {
	view, err := h.svc.GetUser(ctx, in.ID)
	if err != nil {
		return nil, err
	}
	return &adminUserOutput{Body: *view}, nil
}

func (h *Handler) disableUser(ctx context.Context, in *IDInput) (*struct{}, error) {
	return nil, h.setDisabled(ctx, in.ID, true)
}

func (h *Handler) enableUser(ctx context.Context, in *IDInput) (*struct{}, error) {
	return nil, h.setDisabled(ctx, in.ID, false)
}

func (h *Handler) setDisabled(ctx context.Context, id uuid.UUID, disabled bool) error {
	who, err := audit.ActorFrom(ctx)
	if err != nil {
		return err
	}
	return h.svc.SetUserDisabled(ctx, who, id, disabled)
}
