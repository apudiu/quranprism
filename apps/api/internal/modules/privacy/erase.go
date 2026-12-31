package privacy

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// Erasing has two halves. In one transaction everything that the database knows goes, or
// nothing does (erase). What lies elsewhere cannot be part of that, so the same transaction
// writes down who it was (the table erasures) and queues a job. That job removes the rest, says
// goodbye by mail and deletes the row, and with it the last thing that knows the address
// (finishErasure). The job of each day starts it again if it got lost.

const (
	erasePage = 50
	// A mailbox may be full or gone. The address is not kept for longer because of that.
	lastMailFor = 3 * 24 * time.Hour
	// So long after the erasing somebody should have a look.
	overdue = 3 * 24 * time.Hour
	// A running job cannot be deleted. It finds nobody and ends by itself.
	untilItEnds = 5 * time.Second
)

// eraseDue erases everybody whose 30 days are over, each in a transaction of their own. Who
// cannot be erased holds nobody else up, and is tried again.
func (s *Service) eraseDue(ctx context.Context) error {
	now, err := s.databaseNow(ctx)
	if err != nil {
		return err
	}
	cutoff := now.Add(-personal.Grace)
	p := sqlcdb.ListPeopleToEraseParams{AskedBy: cutoff, AtMost: erasePage}
	erased, failed := 0, 0
	for {
		people, err := s.q.ListPeopleToErase(ctx, p)
		if err != nil {
			return fmt.Errorf("privacy: whom to erase: %w", err)
		}
		for _, who := range people {
			p.AfterTime, p.AfterID = who.AskedAt, who.ID
			done, err := s.erase(ctx, who.ID, erasing{
				meant: func(u sqlcdb.User) bool {
					return u.DeletionRequestedAt.Valid && !u.DeletionRequestedAt.Time.After(cutoff)
				},
				by:     audit.Actor{Kind: audit.KindSystem},
				reason: "asked for it, and the 30 days are over",
			})
			switch {
			case ctx.Err() != nil:
				return ctx.Err()
			case err != nil:
				failed++
				s.log.ErrorContext(ctx, "somebody could not be erased", "user_id", who.ID, "err", err)
			case done:
				erased++
			}
		}
		if len(people) < erasePage {
			break
		}
	}
	s.log.InfoContext(ctx, "erased", "people", erased, "failed", failed)
	if failed > 0 {
		// Without ids: River keeps this text.
		return fmt.Errorf("privacy: %d people could not be erased, the log says why", failed)
	}
	return nil
}

// erasing says of whom, by whom and why.
type erasing struct {
	// first is asked in the transaction before anybody is locked. It may be nil.
	first func(context.Context, *sqlcdb.Queries) error
	// meant looks at the account as it is under the lock: somebody may have signed in a moment ago.
	meant  func(sqlcdb.User) bool
	by     audit.Actor
	reason string
}

// erase does the first half. Whoever signs in meanwhile waits, and finds no account.
func (s *Service) erase(ctx context.Context, id uuid.UUID, e erasing) (done bool, err error) {
	now, err := s.databaseNow(ctx)
	if err != nil {
		return false, err
	}
	err = db.Again(ctx, func() error {
		done = false
		return db.InTx(ctx, s.pool, func(tx db.Tx) error {
			if e.first != nil {
				if err := e.first(ctx, tx.Queries); err != nil {
					return err
				}
			}
			account, err := tx.LockUserToErase(ctx, id)
			if db.IsNoRows(err) || err == nil && !e.meant(account) {
				return nil
			}
			if err != nil {
				return fmt.Errorf("privacy: lock user: %w", err)
			}
			exports, err := tx.ListDataExportsOfUser(ctx, id)
			if err != nil {
				return fmt.Errorf("privacy: list exports: %w", err)
			}
			ids := make([]uuid.UUID, len(exports))
			for i, x := range exports {
				ids[i] = x.ID
			}
			// By their addresses only here, while nobody else can have them.
			addresses, err := tx.ListAddressesOfUser(ctx, id)
			if err != nil {
				return fmt.Errorf("privacy: list addresses: %w", err)
			}
			if _, err := queue.Forget(ctx, tx.Pgx, 0, append(ids, id), addresses...); err != nil {
				return err
			}
			if err := s.all.Erase(ctx, tx, id); err != nil {
				return err
			}
			// After it, and without an id: the log says that it was done and when, never to whom.
			if err := s.audit.RecordTx(ctx, tx.Queries, audit.Params{
				Actor: e.by, Action: "user.erase", SubjectType: "user", Changes: map[string]any{"reason": e.reason},
			}); err != nil {
				return err
			}
			erasure, err := tx.CreateErasure(ctx, sqlcdb.CreateErasureParams{
				UserID: id, Email: account.Email, UiLanguage: account.UiLanguage, ExportIds: ids, ErasedAt: now,
			})
			if err != nil {
				return fmt.Errorf("privacy: note erasure: %w", err)
			}
			if err := queue.Once(ctx, s.jobs, tx.Pgx, finishArgs{ErasureID: erasure}); err != nil {
				return err
			}
			s.probe("rows erased")
			done = true
			return nil
		})
	})
	if done = done && err == nil; done {
		s.probe("rows gone")
	}
	return done, err
}

// finishErasure may run as often as it likes. Each step finds nothing the second time. self is
// the job that it runs in.
func (s *Service) finishErasure(ctx context.Context, self int64, id uuid.UUID) error {
	e, err := s.q.GetErasure(ctx, id)
	if db.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("privacy: read erasure: %w", err)
	}
	// First whoever could still write something: a copy that is just being made.
	var left int
	err = db.InTx(ctx, s.pool, func(tx db.Tx) (err error) {
		left, err = queue.Forget(ctx, tx.Pgx, self, append(e.ExportIds, e.UserID))
		return err
	})
	if err != nil {
		return err
	}
	if left > 0 {
		return river.JobSnooze(untilItEnds)
	}
	s.probe("jobs forgotten")
	for _, export := range e.ExportIds {
		if err := s.removeFiles(ctx, export); err != nil {
			return err
		}
	}
	s.probe("copies removed")
	if err := s.guard.Forget(ctx, e.Email, e.UserID.String()); err != nil {
		return err
	}
	if err := s.q.DeleteLoginAttemptsOfNobody(ctx, e.Email); err != nil {
		return fmt.Errorf("privacy: delete attempts: %w", err)
	}
	s.probe("limits forgotten")
	if err := s.sayGoodbye(ctx, e); err != nil {
		if now, noTime := s.databaseNow(ctx); noTime != nil || now.Sub(e.ErasedAt) < lastMailFor {
			return err
		}
		s.log.WarnContext(ctx, "the last mail to somebody who was erased could not be sent", "erasure_id", id, "err", err)
	}
	s.probe("goodbye said")
	if err := s.q.DeleteErasure(ctx, id); err != nil {
		return fmt.Errorf("privacy: finish erasure: %w", err)
	}
	return nil
}

// restartErasures starts the second half of every erasure that is not finished: River gives a
// job up after its last attempt.
func (s *Service) restartErasures(ctx context.Context) error {
	left, err := s.q.ListErasures(ctx)
	if err != nil {
		return fmt.Errorf("privacy: unfinished erasures: %w", err)
	}
	now, err := s.databaseNow(ctx)
	if err != nil {
		return err
	}
	var errs []error
	for _, e := range left {
		if now.Sub(e.ErasedAt) > overdue {
			s.log.ErrorContext(ctx, "an erasure is still not finished", "erasure_id", e.ID, "since", e.ErasedAt)
		}
		errs = append(errs, db.InTx(ctx, s.pool, func(tx db.Tx) error {
			return queue.Once(ctx, s.jobs, tx.Pgx, finishArgs{ErasureID: e.ID})
		}))
	}
	return errors.Join(errs...)
}
