// Package notify tells people what happened: in the inbox, and by email for those who want it
// (docs/prd/notifications.md). Other modules use Send and nothing else.
package notify

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

var errNotFound = httperr.New(http.StatusNotFound, "notification_not_found", "you have no such notification")

// Service is the inbox, the preferences, and what other modules send with.
type Service struct {
	q    *sqlcdb.Queries
	jobs *queue.Client
}

// NewService is the fx constructor.
func NewService(q *sqlcdb.Queries, jobs *queue.Client) *Service { return &Service{q: q, jobs: jobs} }

// Event is something that happened to somebody.
type Event struct {
	Type       Type
	Recipient  uuid.UUID
	Actor      *uuid.UUID // nil: the system
	EntityType string
	EntityID   uuid.UUID
	Data       NotificationData
}

// Send puts the notification and the job of its email into the caller's transaction: both are
// there when that commits, and neither when it does not. What somebody does to themselves is
// dropped, and so is what comes from or goes to somebody who is gone.
//
// Until the transaction ends nobody else can send to this recipient (LockInbox). So it has to
// be a short one: whoever tells many people does it in a transaction for each, or for a few in
// the order of their ids, and never inside of a long job. Lock the people before any other row
// (memory/order-of-locks-on-a-user.md).
func (s *Service) Send(ctx context.Context, tx db.Tx, e Event) error {
	if err := e.check(); err != nil {
		return err
	}
	if e.Actor != nil && *e.Actor == e.Recipient {
		return nil
	}
	data, err := json.Marshal(e.Data)
	if err != nil {
		return fmt.Errorf("notify: encode data: %w", err)
	}
	p := sqlcdb.SendNotificationParams{
		Type: e.Type.name, Recipient: e.Recipient, EntityType: e.EntityType, EntityID: e.EntityID, Data: data,
	}
	if e.Actor != nil {
		p.Actor = pgtype.UUID{Bytes: *e.Actor, Valid: true}
	}
	if there, err := lockPeople(ctx, tx.Queries, e.Recipient, e.Actor); err != nil || !there {
		return err
	}
	if err := tx.LockInbox(ctx, e.Recipient); err != nil {
		return fmt.Errorf("notify: lock inbox: %w", err)
	}
	id, err := tx.SendNotification(ctx, p)
	if err != nil {
		return fmt.Errorf("notify: send %s: %w", e.Type.name, err)
	}
	if _, err := s.jobs.InsertTx(ctx, tx.Pgx, emailArgs{NotificationID: id}, nil); err != nil {
		return fmt.Errorf("notify: queue email: %w", err)
	}
	return nil
}

// lockPeople keeps them from being erased until the transaction ends, and says whether all of
// them are there. Asked first, no key fails: that would end the caller's transaction and write
// the id of somebody who is gone into the log of the database.
func lockPeople(ctx context.Context, q *sqlcdb.Queries, recipient uuid.UUID, actor *uuid.UUID) (bool, error) {
	ids := []uuid.UUID{recipient}
	if actor != nil {
		ids = append(ids, *actor)
	}
	found, err := q.LockPeople(ctx, ids)
	if err != nil {
		return false, fmt.Errorf("notify: lock people: %w", err)
	}
	return len(found) == len(ids), nil
}

// List is one page of the inbox, the latest change first (NOT-6, NOT-7).
//
// Lines move to the top while somebody pages. One that was not shown yet leaves the pages that
// follow; none can come twice, and the paging always ends. Newer says that there was one.
func (s *Service) List(ctx context.Context, recipient uuid.UUID, onlyUnread bool, page pagination.CursorQuery) (*NotificationPage, error) {
	from, err := page.From()
	if err != nil {
		return nil, err
	}
	p := sqlcdb.ListNotificationsParams{Recipient: recipient, OnlyUnread: onlyUnread, MaxRows: int32(page.Limit) + 1}
	if from != nil {
		p.Before, p.BeforeID = pgtype.Timestamptz{Time: from.At, Valid: true}, pgtype.UUID{Bytes: from.ID, Valid: true}
	}
	rows, err := s.q.ListNotifications(ctx, p)
	if err != nil {
		return nil, fmt.Errorf("notify: list: %w", err)
	}
	items, err := withNames(ctx, s.q, rows)
	if err != nil {
		return nil, err
	}
	out := &NotificationPage{}
	var began time.Time
	if from != nil {
		began = from.Began
		out.Newer, err = s.q.NotificationsChangedSince(ctx, sqlcdb.NotificationsChangedSinceParams{Recipient: recipient, Since: began})
		if err != nil {
			return nil, fmt.Errorf("notify: look for newer: %w", err)
		}
	} else if len(items) > 0 {
		began = items[0].UpdatedAt
	}
	out.CursorPage = pagination.Cut(page.Limit, items, func(n Notification) pagination.Cursor {
		return pagination.Cursor{At: n.UpdatedAt, ID: n.ID, Began: began}
	})
	return out, nil
}

// withNames looks up who the actors are now. Nothing else about them goes out: no id, no
// address, no picture.
func withNames(ctx context.Context, q *sqlcdb.Queries, rows []sqlcdb.ListNotificationsRow) ([]Notification, error) {
	var ids []uuid.UUID
	for _, r := range rows {
		ids = append(ids, r.Actors...)
	}
	names := map[uuid.UUID]*string{}
	if len(ids) > 0 {
		found, err := q.ListActorNames(ctx, ids)
		if err != nil {
			return nil, fmt.Errorf("notify: names: %w", err)
		}
		for _, u := range found {
			names[u.ID] = &u.Name
		}
	}
	items := make([]Notification, len(rows))
	for i, r := range rows {
		n := Notification{
			ID: r.ID, Type: NotificationType(r.Type), EntityType: r.EntityType, EntityID: r.EntityID,
			ActorCount: r.ActorCount, Actors: make([]NotificationActor, len(r.Actors)),
			SeenAt: timeOrNil(r.SeenAt), ReadAt: timeOrNil(r.ReadAt), CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
		}
		for j, id := range r.Actors {
			n.Actors[j].Name = names[id]
		}
		if err := json.Unmarshal(r.Data, &n.Data); err != nil {
			return nil, fmt.Errorf("notify: data of %s: %w", r.ID, err)
		}
		items[i] = n
	}
	return items, nil
}

// Unread is the number at the bell (NOT-8).
func (s *Service) Unread(ctx context.Context, recipient uuid.UUID) (int64, error) {
	n, err := s.q.CountUnreadNotifications(ctx, recipient)
	if err != nil {
		return 0, fmt.Errorf("notify: count: %w", err)
	}
	return n, nil
}

// MarkRead is for one that was opened (NOT-9). Twice is no fault.
func (s *Service) MarkRead(ctx context.Context, recipient, id uuid.UUID) error {
	n, err := s.q.MarkNotificationRead(ctx, sqlcdb.MarkNotificationReadParams{ID: id, Recipient: recipient})
	if err != nil {
		return fmt.Errorf("notify: mark read: %w", err)
	}
	if n == 0 {
		return errNotFound
	}
	return nil
}

// MarkAllRead marks what had come by upTo.
func (s *Service) MarkAllRead(ctx context.Context, recipient uuid.UUID, upTo time.Time) error {
	err := db.Again(ctx, func() error {
		return s.q.MarkNotificationsRead(ctx, sqlcdb.MarkNotificationsReadParams{Recipient: recipient, UpTo: upTo})
	})
	if err != nil {
		return fmt.Errorf("notify: mark all read: %w", err)
	}
	return nil
}

// MarkAllSeen is for whoever has opened the inbox or the bell (NOT-5). They stay unread.
func (s *Service) MarkAllSeen(ctx context.Context, recipient uuid.UUID, upTo time.Time) error {
	err := db.Again(ctx, func() error {
		return s.q.MarkNotificationsSeen(ctx, sqlcdb.MarkNotificationsSeenParams{Recipient: recipient, UpTo: upTo})
	})
	if err != nil {
		return fmt.Errorf("notify: mark all seen: %w", err)
	}
	return nil
}

// Preferences has a line for every type. Emails are on until somebody switches them off.
func (s *Service) Preferences(ctx context.Context, id uuid.UUID) (*NotificationPreferences, error) {
	return preferencesOf(ctx, s.q, id)
}

func preferencesOf(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) (*NotificationPreferences, error) {
	rows, err := q.ListNotificationPreferences(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("notify: list preferences: %w", err)
	}
	off := map[string]bool{}
	for _, r := range rows {
		off[r.Type] = !r.Email
	}
	items := make([]NotificationPreference, len(types))
	for i, t := range types {
		items[i] = NotificationPreference{Type: NotificationType(t.name), Email: !off[t.name]}
	}
	return &NotificationPreferences{Items: items}, nil
}

// SetPreference switches the emails of one type on or off.
func (s *Service) SetPreference(ctx context.Context, id uuid.UUID, t NotificationType, email bool) error {
	there, err := s.q.SetNotificationPreference(ctx, sqlcdb.SetNotificationPreferenceParams{UserID: id, Type: string(t), Email: email})
	if err != nil {
		return fmt.Errorf("notify: set preference: %w", err)
	}
	if there == 0 {
		return httperr.Unauthorized() // erased a moment ago
	}
	return nil
}

func timeOrNil(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}
