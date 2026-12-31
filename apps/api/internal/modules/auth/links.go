package auth

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/secret"
)

// Whoever asks for a link gets the same answer in the same time, whether or not the address
// has an account: the request only puts a job into the queue, and the worker looks.

const (
	linkVerify = "verify"
	linkReset  = "reset"

	// Tried for about six minutes. Whoever waits longer has asked again.
	linkAttempts  = 5
	forgetTimeout = 10 * time.Second
)

type linkArgs struct {
	Link  string `json:"link"`
	Email string `json:"email"` // from a caller: nobody knows yet whose it is, so there is no id
}

func (linkArgs) Kind() string { return "auth.send_link" }

func (linkArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: linkAttempts} }

// ResendVerification answers the same whether or not the address has an account.
func (s *Service) ResendVerification(ctx context.Context, email string) error {
	return s.askForLink(ctx, linkVerify, email)
}

// ForgotPassword answers the same whether or not the address has an account.
func (s *Service) ForgotPassword(ctx context.Context, email string) error {
	return s.askForLink(ctx, linkReset, email)
}

func (s *Service) askForLink(ctx context.Context, link, email string) error {
	email = normaliseEmail(email)
	if checkEmail("email", email) != nil {
		return nil // nobody can have it
	}
	if _, err := s.jobs.Insert(ctx, linkArgs{Link: link, Email: email}, nil); err != nil {
		return fmt.Errorf("auth: queue link: %w", err)
	}
	return nil
}

type linkWorker struct {
	river.WorkerDefaults[linkArgs]
	svc  *Service
	mail mailer.Mailer
	pool *pgxpool.Pool
	log  *slog.Logger
}

func newJobs(svc *Service, mail mailer.Mailer, pool *pgxpool.Pool, log *slog.Logger) queue.Jobs {
	w := &linkWorker{svc: svc, mail: mail, pool: pool, log: log.With("module", "auth")}
	return queue.Jobs{Register: func(workers *river.Workers) { river.AddWorker(workers, w) }}
}

// Work satisfies river.Worker. In the end the job is deleted and not kept as completed or
// given up, because its arguments hold an address.
func (w *linkWorker) Work(ctx context.Context, job *river.Job[linkArgs]) error {
	if err := w.send(ctx, job.Args); err != nil {
		if job.Attempt < job.MaxAttempts {
			return err
		}
		w.log.ErrorContext(ctx, "a link was not sent", "link", job.Args.Link, "job_id", job.ID, "err", err)
	}
	return w.forget(ctx, job)
}

func (w *linkWorker) send(ctx context.Context, args linkArgs) error {
	account, err := w.svc.q.GetUserByEmail(ctx, args.Email)
	if db.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("auth: find account: %w", err)
	}
	if args.Link == linkVerify {
		if account.EmailVerifiedAt.Valid {
			return nil
		}
		token, err := w.newToken(ctx, account.ID, newVerification)
		if err != nil || token == "" {
			return err
		}
		return w.post(ctx, verificationMail, account, token)
	}
	token, err := w.newToken(ctx, account.ID, newReset)
	if err != nil || token == "" {
		return err
	}
	return w.post(ctx, resetMail, account, token)
}

// newToken keeps the account from being erased meanwhile. For one that is gone already it
// answers with nothing: a key that fails would write the id of the erased person into the log
// of the database.
func (w *linkWorker) newToken(ctx context.Context, id uuid.UUID, create func(context.Context, *sqlcdb.Queries, uuid.UUID) (string, error)) (token string, err error) {
	err = db.InTx(ctx, w.pool, func(q *sqlcdb.Queries) error {
		there, err := q.LockPeople(ctx, []uuid.UUID{id})
		if err != nil {
			return fmt.Errorf("auth: lock account: %w", err)
		}
		if len(there) == 1 {
			token, err = create(ctx, q, id)
		}
		return err
	})
	return token, err
}

func newReset(ctx context.Context, q *sqlcdb.Queries, id uuid.UUID) (string, error) {
	token, hash := secret.New()
	if err := q.CreatePasswordResetToken(ctx, sqlcdb.CreatePasswordResetTokenParams{
		UserID: id, TokenHash: hash, ExpiresAt: time.Now().Add(resetTTL),
	}); err != nil {
		return "", fmt.Errorf("auth: create reset token: %w", err)
	}
	return token, nil
}

func (w *linkWorker) post(ctx context.Context, kind mailKind, to sqlcdb.User, token string) error {
	m, err := w.svc.letter(kind, to.UiLanguage, to.Email, token, "")
	if err != nil {
		return err
	}
	return w.mail.Send(ctx, m)
}

// forget completes the job and deletes it. River deletes none that still runs, so it is
// completed first, in the same transaction.
func (w *linkWorker) forget(ctx context.Context, job *river.Job[linkArgs]) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), forgetTimeout)
	defer cancel()
	err := pgx.BeginFunc(ctx, w.pool, func(tx pgx.Tx) error {
		if _, err := river.JobCompleteTx[*riverpgxv5.Driver](ctx, tx, job); err != nil {
			return err
		}
		_, err := river.ClientFromContext[pgx.Tx](ctx).JobDeleteTx(ctx, tx, job.ID)
		return err
	})
	if err != nil {
		return fmt.Errorf("auth: forget job: %w", err)
	}
	return nil
}
