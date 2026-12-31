package notify

import (
	"time"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// Notification is one line of the inbox. Everything of the same kind about the same thing is
// one line, which moves to the top (NOT-4).
type Notification struct {
	ID         uuid.UUID           `json:"id" format:"uuid"`
	Type       NotificationType    `json:"type"`
	EntityType string              `json:"entity_type" enum:"playlist"`
	EntityID   uuid.UUID           `json:"entity_id" format:"uuid" doc:"What it is about. It may be deleted by now."`
	ActorCount int32               `json:"actor_count" doc:"How many people did it. 1 for what the system says."`
	Actors     []NotificationActor `json:"actors" doc:"The latest of them, at most five, the last one first. Empty for what the system says."`
	Data       NotificationData    `json:"data"`
	SeenAt     *time.Time          `json:"seen_at" doc:"When it was on a page in front of the caller."`
	ReadAt     *time.Time          `json:"read_at" doc:"Null: unread."`
	CreatedAt  time.Time           `json:"created_at"`
	UpdatedAt  time.Time           `json:"updated_at" doc:"The last time it happened. The list is sorted by it."`
}

// NotificationActor is somebody who did something.
type NotificationActor struct {
	Name *string `json:"name" doc:"Null: a former user."`
}

// NotificationPage is a page of the inbox.
type NotificationPage struct {
	pagination.CursorPage[Notification]
	Newer bool `json:"newer" doc:"Something has come or moved to the top since the first page was read, and is not on the pages that follow. Read the first page again."`
}

// UnreadCount is the number at the bell.
type UnreadCount struct {
	Unread int64 `json:"unread"`
}

// NotificationsUpTo is the body of marking all. It names the newest line that was on the page,
// so that nothing is marked that came meanwhile and was never shown.
type NotificationsUpTo struct {
	UpTo time.Time `json:"up_to" doc:"The updated_at of the first line that was shown, exactly as it was received: a Date of JavaScript would cut it."`
}

// NotificationPreference says whether a type also comes by email (NOT-12). In the inbox all
// of them come.
type NotificationPreference struct {
	Type  NotificationType `json:"type"`
	Email bool             `json:"email"`
}

// NotificationPreferences has one line for each type.
type NotificationPreferences struct {
	Items []NotificationPreference `json:"items"`
}

// NotificationPreferenceRequest is the body of PUT /v1/me/notification-preferences/{type}.
type NotificationPreferenceRequest struct {
	Email bool `json:"email"`
}
