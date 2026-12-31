package notify

import (
	"context"
	"fmt"
	"log/slog"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/secret"
)

const (
	// Tried for about forty minutes. The inbox has it anyway.
	emailAttempts = 7
	// Shorter than queue.SoftStop, so that a worker which is told to stop never cuts a mail off
	// in the middle: then nobody could tell whether it went out.
	sendTimeout = 15 * time.Second
	noteTimeout = 10 * time.Second
)

type emailArgs struct {
	NotificationID uuid.UUID `json:"notification_id"`
}

func (emailArgs) Kind() string { return "notify.email" }

func (emailArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: emailAttempts} }

type emailWorker struct {
	river.WorkerDefaults[emailArgs]
	q       *sqlcdb.Queries
	pool    *pgxpool.Pool
	mail    mailer.Mailer
	baseURL string
	log     *slog.Logger
}

// Work satisfies river.Worker. However the job ends, it does not keep the turn that an earlier
// try has left it with, or the next mail of this type would have to wait for hours.
func (w *emailWorker) Work(ctx context.Context, job *river.Job[emailArgs]) (err error) {
	defer func() {
		if err != nil && job.Attempt < job.MaxAttempts {
			return
		}
		noting, cancel := context.WithTimeout(context.WithoutCancel(ctx), noteTimeout)
		defer cancel()
		if failed := w.q.ReturnNotificationEmail(noting, job.ID); failed != nil {
			w.log.WarnContext(ctx, "the next email has to wait", "job_id", job.ID, "err", failed)
		}
	}()
	return w.send(ctx, job)
}

// send decides by the state of now: somebody may have read it, switched it off or closed the
// account since it was queued.
func (w *emailWorker) send(ctx context.Context, job *river.Job[emailArgs]) error {
	n, err := w.q.GetNotificationForEmail(ctx, job.Args.NotificationID)
	if db.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("notify: read notification: %w", err)
	}
	t, known := typeNamed(n.Type)
	if !known || !n.Welcome || n.IsRead || t.fromPerson && n.ActorName == "" {
		return nil // from somebody who is gone or disabled: there is nothing left to open
	}
	token, hash := secret.New()
	mail, err := write(t, n, w.baseURL, token)
	if err != nil {
		return err
	}
	mail.ID = "notification-" + strconv.FormatInt(job.ID, 10)

	turn, err := w.takeTurn(ctx, job.ID, n, hash)
	if err != nil {
		return fmt.Errorf("notify: claim the hour: %w", err)
	}
	if !turn {
		return nil // NOT-13: in the inbox only
	}

	sending, cancel := context.WithTimeout(context.WithoutCancel(ctx), sendTimeout)
	defer cancel()
	sent := w.mail.Send(sending, mail)

	noting, cancel := context.WithTimeout(context.WithoutCancel(ctx), noteTimeout)
	defer cancel()
	p := sqlcdb.NotificationEmailSentParams{UserID: n.RecipientUserID, Type: n.Type, JobID: job.ID}
	if sent == nil {
		if err := w.q.NotificationEmailSent(noting, p); err != nil {
			// It is out, and the row says so since the claim, only a moment too early.
			w.log.WarnContext(ctx, "the time of an email was not noted", "job_id", job.ID, "err", err)
		}
		return nil
	}
	if err := w.q.NotificationEmailFailed(noting, sqlcdb.NotificationEmailFailedParams(p)); err != nil {
		w.log.WarnContext(ctx, "a failed email counts as sent", "job_id", job.ID, "err", err)
	}
	return fmt.Errorf("notify: email: %w", sent)
}

// takeTurn says whether this job may send now, and keeps the link that stops such emails. The
// person is locked first, as everywhere (memory/order-of-locks-on-a-user.md).
func (w *emailWorker) takeTurn(ctx context.Context, job int64, n sqlcdb.GetNotificationForEmailRow, tokenHash string) (turn bool, err error) {
	err = db.InTx(ctx, w.pool, func(q *sqlcdb.Queries) error {
		if there, err := lockPeople(ctx, q, n.RecipientUserID, nil); err != nil || !there {
			return err
		}
		rows, err := q.ClaimNotificationEmail(ctx, sqlcdb.ClaimNotificationEmailParams{UserID: n.RecipientUserID, Type: n.Type, JobID: job})
		if err != nil || rows == 0 {
			return err
		}
		turn = true
		return q.CreateUnsubscribe(ctx, sqlcdb.CreateUnsubscribeParams{TokenHash: tokenHash, UserID: n.RecipientUserID, Type: n.Type})
	})
	return turn, err
}

// write puts the words of the type into the language of the account.
func write(t Type, n sqlcdb.GetNotificationForEmailRow, baseURL, token string) (mailer.Mail, error) {
	language := n.UiLanguage
	w, ok := t.mail[language]
	if !ok {
		language = "en"
		w = t.mail[language]
	}
	common := commonWords[language]
	name := mailer.Name(n.ActorName)
	if name == "" {
		name = common.somebody
	}
	fill := func(s string) string { return strings.ReplaceAll(s, "{name}", name) }
	stop := baseURL + UnsubscribePath + "?" + url.Values{"token": {token}}.Encode()
	m, err := mailer.Letter{
		Language: language, Subject: fill(w.subject), Before: []string{fill(w.text)},
		Button: mailer.Link{Words: w.button, URL: baseURL + "/" + language + strings.ReplaceAll(t.page, "{id}", n.EntityID.String())},
		Foot: []mailer.Link{
			{Words: common.stop, URL: stop},
			{Words: common.settings, URL: baseURL + "/" + language + "/settings"},
		},
	}.Mail(n.Email)
	m.Unsubscribe = stop
	if err != nil {
		return m, fmt.Errorf("notify: write email: %w", err)
	}
	return m, nil
}

// old is what nobody needs any more.
func old(q *sqlcdb.Queries) []personal.Old {
	return []personal.Old{
		{What: "read notifications", Term: personal.NotificationsRead, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteReadNotifications(ctx, sqlcdb.DeleteReadNotificationsParams{Before: before, AtMost: atMost})
		}},
		{What: "notifications", Term: personal.NotificationsUnread, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteOldNotifications(ctx, sqlcdb.DeleteOldNotificationsParams{Before: before, AtMost: atMost})
		}},
		{What: "turns of emails", Term: personal.NotificationEmails, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteOldNotificationEmails(ctx, sqlcdb.DeleteOldNotificationEmailsParams{Before: before, AtMost: atMost})
		}},
		{What: "links that stop emails", Term: personal.Unsubscribes, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
			return q.DeleteOldUnsubscribes(ctx, sqlcdb.DeleteOldUnsubscribesParams{Before: before, AtMost: atMost})
		}},
	}
}

func newJobs(q *sqlcdb.Queries, pool *pgxpool.Pool, mail mailer.Mailer, cfg *config.Config, log *slog.Logger) queue.Jobs {
	log = log.With("module", "notify")
	return queue.Jobs{
		Register: func(workers *river.Workers) {
			river.AddWorker(workers, &emailWorker{q: q, pool: pool, mail: mail, baseURL: cfg.App.BaseURL, log: log})
		},
	}
}
