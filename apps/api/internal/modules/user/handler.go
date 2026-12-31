package user

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Handler owns /v1/me, where people manage their own account. /v1/auth belongs to the auth
// module; the copy of one's data and leaving belong to the privacy module.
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
	huma.Register(api, h.guard.Active(huma.Operation{
		OperationID: "update-me", Method: http.MethodPatch, Path: "/v1/me",
		Summary: "Change name, picture or language", Tags: tags,
	}), h.update)
}

type meOutput struct{ Body Me }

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
	updated, err := h.svc.UpdateProfile(ctx, id, in.Body)
	if err != nil {
		return nil, err
	}
	return &userOutput{Body: *updated}, nil
}
