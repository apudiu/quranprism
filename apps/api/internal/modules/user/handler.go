package user

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Handler owns /v1/me, where people manage their own account. /v1/auth
// belongs to the auth module.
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
	tags := []string{"me"}
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "get-me", Method: http.MethodGet, Path: "/v1/me",
		Summary: "The signed-in user", Tags: tags,
	}), h.get)
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "update-me", Method: http.MethodPatch, Path: "/v1/me",
		Summary: "Change name or picture", Tags: tags,
	}), h.update)
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "delete-me", Method: http.MethodDelete, Path: "/v1/me",
		Summary: "Ask for the account to be deleted", Tags: tags, DefaultStatus: http.StatusAccepted,
	}), h.requestDeletion)
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "request-data-export", Method: http.MethodPost, Path: "/v1/me/data-export",
		Summary: "Ask for a copy of all own data", Tags: tags, DefaultStatus: http.StatusAccepted,
	}), h.requestDataExport)
}

type meOutput struct{ Body MeView }

func (h *Handler) get(ctx context.Context, _ *struct{}) (*meOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	me, err := h.svc.Me(ctx, id)
	if err != nil {
		return nil, err
	}
	return &meOutput{Body: *me}, nil
}

type updateMeInput struct{ Body UpdateProfileRequest }

type userOutput struct{ Body User }

func (h *Handler) update(ctx context.Context, in *updateMeInput) (*userOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	updated, err := h.svc.UpdateProfile(ctx, id, in.Body.Name, in.Body.AvatarURL)
	if err != nil {
		return nil, err
	}
	return &userOutput{Body: *updated}, nil
}

type deletionOutput struct{ Body DeletionResponse }

// requestDeletion stamps deletion_requested_at, which starts the 30 days of
// PRV-4. The cron worker deletes the row when they are over; signing in before
// that cancels it.
func (h *Handler) requestDeletion(ctx context.Context, _ *struct{}) (*deletionOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.svc.StartDeletionGrace(ctx, id); err != nil {
		return nil, err
	}
	return &deletionOutput{Body: DeletionResponse{Status: "deletion_requested", GraceDays: 30}}, nil
}

type dataExportOutput struct{ Body DataExportResponse }

// requestDataExport is the entry point of PRV-1. For now it only acknowledges:
// the River job that builds the archive comes with a later task.
func (h *Handler) requestDataExport(ctx context.Context, _ *struct{}) (*dataExportOutput, error) {
	if _, err := httpmw.UserID(ctx); err != nil {
		return nil, err
	}
	return &dataExportOutput{Body: DataExportResponse{Status: "queued"}}, nil
}
