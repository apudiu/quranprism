package privacy

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// The arguments of all of them are ids. queue.Forget finds those that name a person or one of
// their copies.

type exportArgs struct {
	ExportID uuid.UUID `json:"export_id"`
}

func (exportArgs) Kind() string { return "privacy.export" }

// InsertOpts: tried for about a quarter of an hour. Then the person hears of it and can ask again.
func (exportArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{MaxAttempts: 6} }

type removeArgs struct {
	ExportID uuid.UUID `json:"export_id"`
}

func (removeArgs) Kind() string { return "privacy.remove_export" }

type finishArgs struct {
	ErasureID uuid.UUID `json:"erasure_id"`
}

func (finishArgs) Kind() string { return "privacy.finish_erasure" }

// eraseArgs and cleanArgs are the two jobs of each day.
type eraseArgs struct{}

func (eraseArgs) Kind() string { return "privacy.erase" }

type cleanArgs struct{}

func (cleanArgs) Kind() string { return "privacy.clean" }

// long is for jobs that go through many people or files.
const long = 30 * time.Minute

type exportWorker struct {
	river.WorkerDefaults[exportArgs]
	s *Service
}

func (w *exportWorker) Timeout(*river.Job[exportArgs]) time.Duration { return long }

func (w *exportWorker) Work(ctx context.Context, job *river.Job[exportArgs]) (err error) {
	ended := false
	defer func() { // also after a panic, which goes on from here
		if ended && err == nil || job.Attempt < job.MaxAttempts || errors.Is(ctx.Err(), context.Canceled) { // the worker stops: tried again
			return
		}
		w.s.log.ErrorContext(ctx, "a copy of somebody's data could not be made", "export_id", job.Args.ExportID, "err", err)
		noting, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		err = errors.Join(err, w.s.giveUp(noting, job.Args.ExportID))
	}()
	err = w.s.makeExport(ctx, job.Args.ExportID)
	ended = true
	return err
}

// worker is for jobs that are one call.
type worker[T river.JobArgs] struct {
	river.WorkerDefaults[T]
	do func(ctx context.Context, self int64, args T) error
}

func (w *worker[T]) Work(ctx context.Context, job *river.Job[T]) error {
	return w.do(ctx, job.ID, job.Args)
}
func (w *worker[T]) Timeout(*river.Job[T]) time.Duration { return long }

func newJobs(s *Service) queue.Jobs {
	return queue.Jobs{
		Register: func(workers *river.Workers) {
			river.AddWorker(workers, &exportWorker{s: s})
			river.AddWorker(workers, &mailWorker{s: s})
			river.AddWorker(workers, &worker[removeArgs]{do: func(ctx context.Context, _ int64, a removeArgs) error { return s.removeExport(ctx, a.ExportID) }})
			river.AddWorker(workers, &worker[finishArgs]{do: func(ctx context.Context, self int64, a finishArgs) error {
				return s.finishErasure(ctx, self, a.ErasureID)
			}})
			river.AddWorker(workers, &worker[eraseArgs]{do: func(ctx context.Context, _ int64, _ eraseArgs) error {
				return errors.Join(s.eraseDue(ctx), s.restartErasures(ctx))
			}})
			river.AddWorker(workers, &worker[cleanArgs]{do: func(ctx context.Context, _ int64, _ cleanArgs) error {
				return errors.Join(s.tidyExports(ctx), s.deleteOld(ctx))
			}})
		},
		Periodic: []*river.PeriodicJob{queue.Daily(3, eraseArgs{}), queue.Daily(4, cleanArgs{})},
	}
}

const stepOfCleaning = 1000

// deleteOld deletes what every module has kept long enough, in steps: no transaction is long,
// and none holds many rows. The terms and their reasons are in personal/terms.go.
func (s *Service) deleteOld(ctx context.Context) error {
	now, err := s.databaseNow(ctx)
	if err != nil {
		return err
	}
	var errs []error
	for _, o := range s.old {
		before, total := now.Add(-o.Term), int64(0)
		for {
			var n int64
			err := db.Again(ctx, func() (err error) {
				n, err = o.Delete(ctx, before, stepOfCleaning)
				return err
			})
			if err != nil {
				errs = append(errs, fmt.Errorf("privacy: delete old %s: %w", o.What, err)) // the others still go
				break
			}
			if total += n; n < stepOfCleaning {
				break
			}
		}
		s.log.InfoContext(ctx, "old rows deleted", "of", o.What, "rows", total)
	}
	return errors.Join(errs...)
}

// old is what this module keeps itself.
func old(q *sqlcdb.Queries) []personal.Old {
	return []personal.Old{{What: "requests for a copy", Term: personal.CopyRequests, Delete: func(ctx context.Context, before time.Time, atMost int32) (int64, error) {
		return q.DeleteOldDataExports(ctx, sqlcdb.DeleteOldDataExportsParams{Before: before, AtMost: atMost})
	}}}
}
