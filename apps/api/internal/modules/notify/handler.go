package notify

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Handler owns /v1/me/notifications, /v1/me/notification-preferences and the way out of emails.
type Handler struct {
	svc   *Service
	guard *httpmw.Guard
}

// NewHandler is the fx constructor.
func NewHandler(svc *Service, guard *httpmw.Guard) *Handler { return &Handler{svc: svc, guard: guard} }

var _ router.Registrar = (*Handler)(nil)

// Register satisfies router.Registrar.
func (h *Handler) Register(api huma.API) {
	const inbox, preferences = "/v1/me/notifications", "/v1/me/notification-preferences"
	tags := []string{"notifications"}
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "list-notifications", Method: http.MethodGet, Path: inbox,
		Summary: "The own inbox, the latest change first", Tags: tags,
	}), h.list)
	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "count-unread-notifications", Method: http.MethodGet, Path: inbox + "/unread-count",
		Summary: "The number at the bell", Tags: tags,
	}), h.unread)
	huma.Register(api, h.guard.Active(huma.Operation{
		OperationID: "mark-notification-read", Method: http.MethodPost, Path: inbox + "/{id}/read",
		Summary: "Mark one as read", Tags: tags, DefaultStatus: http.StatusNoContent,
	}), h.markRead)
	huma.Register(api, h.guard.Active(huma.Operation{
		OperationID: "mark-all-notifications-read", Method: http.MethodPost, Path: inbox + "/mark-all-read",
		Summary: "Mark as read what was on the page, and what is older", Tags: tags, DefaultStatus: http.StatusNoContent,
	}), h.markAllRead)
	huma.Register(api, h.guard.Active(huma.Operation{
		OperationID: "mark-all-notifications-seen", Method: http.MethodPost, Path: inbox + "/mark-all-seen",
		Summary: "Say that the inbox or the bell was opened; they stay unread", Tags: tags, DefaultStatus: http.StatusNoContent,
	}), h.markAllSeen)

	huma.Register(api, h.guard.SignedIn(huma.Operation{
		OperationID: "list-notification-preferences", Method: http.MethodGet, Path: preferences,
		Summary: "Which notifications also come by email", Tags: tags,
	}), h.listPreferences)
	huma.Register(api, h.guard.Active(huma.Operation{
		OperationID: "set-notification-preference", Method: http.MethodPut, Path: preferences + "/{type}",
		Summary: "Switch the emails of one type on or off", Tags: tags, DefaultStatus: http.StatusNoContent,
	}), h.setPreference)

	// Public: the token in the email is all there is. The limit is wide, because the mail
	// programs of many people post from the same few addresses.
	const perMinute = 600
	huma.Register(api, h.guard.Limited("unsubscribe_page", perMinute, time.Minute, huma.Operation{
		OperationID: "show-unsubscribe", Method: http.MethodGet, Path: UnsubscribePath,
		Summary: "The page behind the link in an email; it changes nothing", Tags: tags, Responses: htmlAnswers(),
	}), h.showUnsubscribe)
	huma.Register(api, h.guard.Limited("unsubscribe", perMinute, time.Minute, huma.Operation{
		OperationID: "unsubscribe", Method: http.MethodPost, Path: UnsubscribePath,
		Summary: "Switch off the emails of one type for one person (RFC 8058)", Tags: tags, Responses: htmlAnswers(),
	}), h.doUnsubscribe)
}

type listInput struct {
	pagination.CursorQuery
	Filter string `query:"filter" enum:"unread" doc:"Leave it out for all."`
}

type listOutput struct{ Body NotificationPage }

func (h *Handler) list(ctx context.Context, in *listInput) (*listOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.List(ctx, id, in.Filter == "unread", in.CursorQuery)
	if err != nil {
		return nil, err
	}
	return &listOutput{Body: *out}, nil
}

type unreadOutput struct{ Body UnreadCount }

func (h *Handler) unread(ctx context.Context, _ *struct{}) (*unreadOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	n, err := h.svc.Unread(ctx, id)
	if err != nil {
		return nil, err
	}
	return &unreadOutput{Body: UnreadCount{Unread: n}}, nil
}

type markReadInput struct {
	ID uuid.UUID `path:"id" format:"uuid"`
}

func (h *Handler) markRead(ctx context.Context, in *markReadInput) (*struct{}, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.MarkRead(ctx, id, in.ID)
}

type upToInput struct{ Body NotificationsUpTo }

func (h *Handler) markAllRead(ctx context.Context, in *upToInput) (*struct{}, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.MarkAllRead(ctx, id, in.Body.UpTo)
}

func (h *Handler) markAllSeen(ctx context.Context, in *upToInput) (*struct{}, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.MarkAllSeen(ctx, id, in.Body.UpTo)
}

type preferencesOutput struct{ Body NotificationPreferences }

func (h *Handler) listPreferences(ctx context.Context, _ *struct{}) (*preferencesOutput, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.Preferences(ctx, id)
	if err != nil {
		return nil, err
	}
	return &preferencesOutput{Body: *out}, nil
}

type setPreferenceInput struct {
	Type NotificationType `path:"type"`
	Body NotificationPreferenceRequest
}

func (h *Handler) setPreference(ctx context.Context, in *setPreferenceInput) (*struct{}, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return nil, err
	}
	return nil, h.svc.SetPreference(ctx, id, in.Type, in.Body.Email)
}
