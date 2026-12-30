package audit

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Handler lets staff read the log (ADM-13). Nothing changes or deletes it.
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
	huma.Register(api, h.guard.Permission("audit_log:view", huma.Operation{
		OperationID: "list-audit-log", Method: http.MethodGet, Path: "/v1/admin/audit-log",
		Summary: "What was changed, by whom, newest first", Tags: []string{"admin"},
	}), h.list)
}

// ActorFrom is the caller as the log names them. For operations behind a Guard.
func ActorFrom(ctx context.Context) (Actor, error) {
	id, err := httpmw.UserID(ctx)
	if err != nil {
		return Actor{}, err
	}
	return Actor{UserID: &id, Kind: KindUser}, nil
}

// AuditEntry is one row of the log.
type AuditEntry struct {
	ID          uuid.UUID      `json:"id" format:"uuid"`
	ActorKind   string         `json:"actor_kind" enum:"user,cli,system" doc:"Who acted: a user, somebody at the command line of a server, or the system itself."`
	ActorUserID *uuid.UUID     `json:"actor_user_id,omitempty" format:"uuid"`
	ActorName   *string        `json:"actor_name,omitempty" doc:"Absent when no user acted, or the user was deleted."`
	ActorEmail  string         `json:"actor_email,omitempty"`
	Action      string         `json:"action" example:"group.create"`
	SubjectType string         `json:"subject_type" example:"group"`
	SubjectID   *uuid.UUID     `json:"subject_id,omitempty" format:"uuid"`
	SubjectName *string        `json:"subject_name" doc:"The name that the user or group has now. Null when there is none any more."`
	Changes     map[string]any `json:"changes,omitempty" doc:"What changed. The keys depend on the action. Beside group_id stands group_name, the name that the group has now, null when it is gone."`
	CreatedAt   time.Time      `json:"created_at"`
}

type listInput struct {
	pagination.Query
	ActorUserID uuid.UUID `query:"actor_user_id" format:"uuid"`
	Action      string    `query:"action"`
	SubjectType string    `query:"subject_type"`
	SubjectID   uuid.UUID `query:"subject_id" format:"uuid"`
}

type listOutput struct{ Body pagination.Page[AuditEntry] }

func (h *Handler) list(ctx context.Context, in *listInput) (*listOutput, error) {
	rows, err := h.svc.q.ListAuditLog(ctx, sqlcdb.ListAuditLogParams{
		Limit: int32(in.Limit), Offset: int32(in.Offset),
		ActorUserID: filterID(in.ActorUserID), Action: filterText(in.Action),
		SubjectType: filterText(in.SubjectType), SubjectID: filterID(in.SubjectID),
	})
	if err != nil {
		return nil, fmt.Errorf("audit: list: %w", err)
	}
	items := make([]AuditEntry, len(rows))
	var total int64
	for i, r := range rows {
		items[i] = AuditEntry{
			ID: r.ID, ActorKind: r.ActorKind, ActorUserID: idOrNil(r.ActorUserID),
			ActorName: r.ActorName, ActorEmail: r.ActorEmail,
			Action: r.Action, SubjectType: r.SubjectType, SubjectID: idOrNil(r.SubjectID), CreatedAt: r.CreatedAt,
		}
		if r.Changes != nil {
			if err := json.Unmarshal(r.Changes, &items[i].Changes); err != nil {
				return nil, fmt.Errorf("audit: changes of %s: %w", r.ID, err)
			}
		}
		if _, ok := items[i].Changes["group_id"]; ok {
			items[i].Changes["group_name"] = r.ChangesGroupName
		}
		if items[i].SubjectName = r.SubjectUserName; items[i].SubjectName == nil {
			items[i].SubjectName = r.SubjectGroupName
		}
		total = r.Total
	}
	return &listOutput{Body: pagination.Of(in.Query, items, total)}, nil
}

func filterID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: id != uuid.Nil} }

func filterText(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func idOrNil(id pgtype.UUID) *uuid.UUID {
	if !id.Valid {
		return nil
	}
	return (*uuid.UUID)(&id.Bytes)
}
