package recitation

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"

	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// takesWait is how long an uploaded sample may wait for its confirmation.
const takesWait = 24 * time.Hour

// TidyArgs is the job of every hour that looks after what others left behind.
type TidyArgs struct{}

// Kind names the job in the queue.
func (TidyArgs) Kind() string { return "audio_tidy" }

type tidyWorker struct {
	river.WorkerDefaults[TidyArgs]
	svc *Service
}

func (w *tidyWorker) Work(ctx context.Context, _ *river.Job[TidyArgs]) error {
	return w.svc.TidyUp(ctx)
}

func (w *tidyWorker) Timeout(*river.Job[TidyArgs]) time.Duration { return 30 * time.Minute }

// TidyUp queues the job of every upload that waits for one, gives up what never arrived, and
// deletes the files of what was refused or given up a day ago, and samples that no
// confirmation named within a day.
func (s *Service) TidyUp(ctx context.Context) error {
	lost := db.InTx(ctx, s.pool, func(tx db.Tx) error {
		ids, err := tx.ListLostUploads(ctx)
		if err != nil {
			return fmt.Errorf("recitation: lost uploads: %w", err)
		}
		again := make([]river.JobArgs, len(ids))
		for i, id := range ids {
			again[i] = MeasureArgs{UploadID: id}
		}
		return queue.OnceEach(ctx, s.jobs, tx.Pgx, again)
	})
	n, err := s.q.DiscardAbandoned(ctx)
	if n > 0 {
		s.log.WarnContext(ctx, "uploads that never came to an end are given up", "files", n)
	}
	failed := []error{lost, err}
	reciters, err := s.q.ListRecitersToTidy(ctx)
	failed = append(failed, err)
	for _, id := range reciters {
		for more := true; more; {
			var err error
			if more, err = s.letFilesGo(ctx, id); err != nil && !catalog.IsPurged(err) && !errors.Is(err, errReciterNotFound) {
				failed = append(failed, fmt.Errorf("recitation: files of the reciter %s: %w", id, err)) // the others are looked at all the same
			}
		}
	}
	commissioned, err := s.q.ListCommissionedReciters(ctx)
	failed = append(failed, err)
	for _, id := range commissioned {
		if err := s.LetTakesGo(ctx, id, time.Now().Add(-takesWait)); err != nil && !catalog.IsPurged(err) && !errors.Is(err, errReciterNotFound) {
			failed = append(failed, fmt.Errorf("recitation: takes of the reciter %s: %w", id, err))
		}
	}
	failed = append(failed, s.q.ForgetOldOpenings(ctx))
	return errors.Join(failed...)
}

// LetTakesGo deletes the samples that came before then and that nobody named. The Sources are held, so that no
// confirmation can name one at this moment.
func (s *Service) LetTakesGo(ctx context.Context, reciter uuid.UUID, before time.Time) error {
	return db.InTx(ctx, s.pool, func(tx db.Tx) error {
		if _, err := lockReciter(ctx, tx, reciter, catalog.OpenSources); err != nil {
			return err
		}
		named, err := tx.ListTakeKeys(ctx, reciter)
		if err != nil {
			return err
		}
		for take, err := range s.files.List(ctx, storage.Private, catalog.RawTakes(reciter)) {
			if err != nil {
				return err
			}
			if !take.Modified.Before(before) || slices.Contains(named, take.Key) {
				continue
			}
			if err := s.files.Delete(ctx, storage.Private, take.Key); err != nil {
				return err
			}
		}
		return nil
	})
}

// letFilesGo deletes some files of one Reciter that nothing needs any more, while its Sources
// are held: nobody can then upload the same file again between the look and the deletion.
func (s *Service) letFilesGo(ctx context.Context, reciter uuid.UUID) (more bool, err error) {
	err = db.InTx(ctx, s.pool, func(tx db.Tx) error {
		if _, err := lockReciter(ctx, tx, reciter, catalog.OpenSources); err != nil {
			return err
		}
		files, err := tx.ListFilesToLetGo(ctx, reciter)
		if err != nil {
			return err
		}
		for _, f := range files {
			if !f.IsNeeded {
				if err := s.files.Delete(ctx, storage.Private, f.ObjectKey); err != nil {
					return err
				}
			}
			if err := tx.MarkLetGo(ctx, f.UploadIds); err != nil {
				return err
			}
		}
		more = len(files) > 0
		return nil
	})
	return more && err == nil, err
}
