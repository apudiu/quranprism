package personal

import (
	"context"
	"time"

	"go.uber.org/fx"
)

const day = 24 * time.Hour

// How long something about a person is kept, each with its reason. **All terms stand here**:
// what the privacy policy promises is read from this list. Everything else is kept until the
// person deletes it or leaves.
const (
	// Grace is the time in which signing in stops the deletion of an account (PRV-4).
	Grace = 30 * day

	// CopyOfData is how long somebody can fetch the copy of their data: long enough for whoever
	// reads mails once a week, and short, since the file holds everything at once (S90).
	CopyOfData = 7 * day
	// CopyRequests is how long it stands in the settings that a copy was asked for. The limit of
	// one in 24 hours needs a day.
	CopyRequests = 30 * day

	// LoginAttempts by address. The lockout needs a quarter of an hour; a month is for whoever
	// asks whether somebody tried to get into their account. Also those to addresses that
	// nobody has here.
	LoginAttempts = 30 * day
	// SessionsExpired: they answer like one that never was, so nothing needs them.
	SessionsExpired = 0
	// SessionsEnded: signed out, or ended because a token was stolen. A week to look into that.
	SessionsEnded = 7 * day
	// LinksExpired: links of mails and changes of address that nobody finished. They open
	// nothing any more.
	LinksExpired = 0

	// NotificationsRead and NotificationsUnread (S72).
	NotificationsRead   = 90 * day
	NotificationsUnread = 365 * day
	// NotificationEmails says when the last email of a type went out. The limit of one an hour
	// needs a few hours.
	NotificationEmails = 7 * day
	// Unsubscribes are the links that stop emails: people open old mails too (S72).
	Unsubscribes = 400 * day
)

// Old is something that is kept for a time and no longer.
type Old struct {
	What string
	Term time.Duration
	// Delete removes at most so many rows from before that time, and says how many it were. It
	// is called until there are none left, so no table is held for long.
	Delete func(ctx context.Context, before time.Time, atMost int32) (int64, error)
}

// ProvideOld takes a function that returns a []Old. A job deletes each day what is too old.
func ProvideOld(constructor any) fx.Option {
	return fx.Provide(fx.Annotate(constructor, fx.ResultTags(`group:"old_data,flatten"`)))
}
