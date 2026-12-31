package privacy

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/apudiu/quranprism/api/internal/modules/auth"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// passwordLimit counts for the account, wherever the guesses come from.
var passwordLimit = httpmw.NewPersonLimit("delete_account", 10, time.Hour)

// Handler owns /v1/me/data-export and /v1/me/deletion. No operation takes an id: each is about
// whoever is signed in, and there is no way to name somebody else.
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

// Register satisfies router.Registrar. All of them ask the database about the account and not
// only the token, also for reading: a token outlives its session by some minutes. An address
// that is not confirmed is no reason to refuse, since the right does not depend on it.
func (h *Handler) Register(api huma.API) {
	op := func(id, method, path, summary string, status int) huma.Operation {
		return h.guard.Active(huma.Operation{
			OperationID: id, Method: method, Path: "/v1/me" + path, Summary: summary, Tags: []string{"me"}, DefaultStatus: status,
		})
	}
	huma.Register(api, op("get-data-export", http.MethodGet, "/data-export", "How far the copy of all own data is", http.StatusOK), h.getExport)
	huma.Register(api, h.guard.Limited("data_export", 60, time.Hour,
		op("request-data-export", http.MethodPost, "/data-export", "Ask for a copy of all own data", http.StatusAccepted)), h.requestExport)
	huma.Register(api, op("create-data-export-link", http.MethodPost, "/data-export/link", "Get an address for the copy, for five minutes", http.StatusOK), h.exportLink)
	huma.Register(api, h.guard.Limited("delete_account", 20, time.Hour,
		op("request-account-deletion", http.MethodPost, "/deletion", "Ask for the account to be deleted in 30 days, and sign out everywhere", http.StatusAccepted)), h.requestDeletion)
}

type exportOutput struct{ Body DataExport }

func (h *Handler) getExport(ctx context.Context, _ *struct{}) (*exportOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.Export(ctx, id)
	if err != nil {
		return nil, err
	}
	return &exportOutput{Body: *out}, nil
}

func (h *Handler) requestExport(ctx context.Context, _ *struct{}) (*exportOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.RequestExport(ctx, id)
	if err != nil {
		return nil, err
	}
	return &exportOutput{Body: *out}, nil
}

type exportLinkOutput struct{ Body DataExportLink }

func (h *Handler) exportLink(ctx context.Context, _ *struct{}) (*exportLinkOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.ExportLink(ctx, id)
	if err != nil {
		return nil, err
	}
	return &exportLinkOutput{Body: *out}, nil
}

type deletionInput struct{ Body AccountDeletionRequest }

type deletionOutput struct {
	SetCookie http.Cookie `header:"Set-Cookie"`
	Body      AccountDeletion
}

func (h *Handler) requestDeletion(ctx context.Context, in *deletionInput) (*deletionOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	if err := h.guard.Allow(ctx, passwordLimit, id.String()); err != nil {
		return nil, err
	}
	from, err := h.svc.RequestDeletion(ctx, id, in.Body.CurrentPassword)
	if err != nil {
		return nil, err
	}
	return &deletionOutput{
		SetCookie: auth.ExpiredCookie(h.cfg),
		Body:      AccountDeletion{DeletedFrom: from, GraceDays: int(personal.Grace / (24 * time.Hour))},
	}, nil
}
