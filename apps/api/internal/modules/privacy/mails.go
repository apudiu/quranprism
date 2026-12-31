package privacy

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// These mails are about somebody's account and data. Nobody can switch them off, and they go to
// an address that is not confirmed as well: whoever typed it wrong did not mean a stranger, and
// none of them says more than that there is an account.

type mailKind string

const (
	leaving    mailKind = "leaving"
	returned   mailKind = "returned"
	copyReady  mailKind = "copy_ready"
	copyFailed mailKind = "copy_failed"
	goodbye    mailKind = "goodbye"
)

// pages of the web app that the button leads to. The last mail has none.
var pages = map[mailKind]string{leaving: "/sign-in", returned: "/settings", copyReady: "/settings", copyFailed: "/settings"}

// post queues them in the transaction that is the reason for one.
type post struct {
	jobs    *queue.Client
	baseURL string
}

func newPost(jobs *queue.Client, cfg *config.Config) post { return post{jobs, cfg.App.BaseURL} }

// Returned satisfies auth.Returns.
func (p post) Returned(ctx context.Context, tx db.Tx, id uuid.UUID) error {
	return p.send(ctx, tx, returned, id)
}

func (p post) send(ctx context.Context, tx db.Tx, kind mailKind, to uuid.UUID) error {
	if _, err := p.jobs.InsertTx(ctx, tx.Pgx, mailArgs{Mail: kind, UserID: to}, nil); err != nil {
		return fmt.Errorf("privacy: queue mail: %w", err)
	}
	return nil
}

func (p post) letter(kind mailKind, language, to string, day time.Time) (mailer.Mail, error) {
	w, ok := mailWords[language][kind]
	if !ok {
		language = "en"
		w = mailWords[language][kind]
	}
	fill := func(s string) string { return strings.ReplaceAll(s, "{date}", mailer.Date(language, day)) }
	l := mailer.Letter{Language: language, Subject: fill(w.subject), After: []string{fill(w.after)}}
	for _, line := range w.before {
		l.Before = append(l.Before, fill(line))
	}
	if page := pages[kind]; page != "" {
		l.Button = mailer.Link{Words: w.button, URL: p.baseURL + "/" + language + page}
	}
	m, err := l.Mail(to)
	if err != nil {
		return m, fmt.Errorf("privacy: write mail: %w", err)
	}
	return m, nil
}

type mailArgs struct {
	Mail   mailKind  `json:"mail"`
	UserID uuid.UUID `json:"user_id"`
}

func (mailArgs) Kind() string { return "privacy.mail" }

// InsertOpts: tried for about three hours.
func (mailArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 10} }

type mailWorker struct {
	river.WorkerDefaults[mailArgs]
	s *Service
}

// Work looks at the state of now: what the mail was to say may not be true any more.
func (w *mailWorker) Work(ctx context.Context, job *river.Job[mailArgs]) error {
	u, err := w.s.q.GetUserByID(ctx, job.Args.UserID)
	if db.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("privacy: find person: %w", err)
	}
	isLeaving := u.DeletionRequestedAt.Valid
	if isLeaving != (job.Args.Mail == leaving) {
		return nil
	}
	day := u.DeletionRequestedAt.Time.Add(personal.Grace)
	if job.Args.Mail == copyReady {
		rows, err := w.s.q.ListDataExportsOfUser(ctx, u.ID)
		if err != nil {
			return fmt.Errorf("privacy: list exports: %w", err)
		}
		f := toFetch(rows, w.s.now())
		if f == nil {
			return nil
		}
		day = f.ExpiresAt.Time
	}
	m, err := w.s.post.letter(job.Args.Mail, u.UiLanguage, u.Email, day)
	if err != nil {
		return err
	}
	m.ID = "account-" + strconv.FormatInt(job.ID, 10)
	return w.s.mail.Send(ctx, m)
}

// sayGoodbye is the last mail. A worker that dies right after it sends it twice, with the same
// id: better than never to say that it is done.
func (s *Service) sayGoodbye(ctx context.Context, e sqlcdb.Erasure) error {
	m, err := s.post.letter(goodbye, e.UiLanguage, e.Email, e.ErasedAt)
	if err != nil {
		return err
	}
	m.ID = "erasure-" + e.ID.String()
	return s.mail.Send(ctx, m)
}

// partNames are the parts of an export that have words, for the test.
func partNames(language string) []string {
	var names []string
	for name := range readmeWords[language].parts {
		names = append(names, name)
	}
	slices.Sort(names)
	return names
}
