package recitation

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// MeasureArgs is the job that measures one file. With the last one of a request it takes all
// of them, or none.
type MeasureArgs struct {
	UploadID uuid.UUID `json:"upload_id"`
}

// Kind names the job in the queue.
func (MeasureArgs) Kind() string { return "audio_measure" }

// measureAttempts take more than an hour, which is longer than the store is away for.
const measureAttempts = 8

// InsertOpts satisfies river.JobArgsWithInsertOpts. A zip brings hundreds of these, and what
// somebody waits for, such as a mail, goes before them.
func (MeasureArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{MaxAttempts: measureAttempts, Priority: 3}
}

type measureWorker struct {
	river.WorkerDefaults[MeasureArgs]
	svc *Service
}

func (w *measureWorker) Work(ctx context.Context, job *river.Job[MeasureArgs]) error {
	err := w.svc.measureSafely(ctx, job.Args.UploadID)
	if errors.Is(err, errUploadNotFound) || errors.Is(err, errReciterNotFound) || catalog.IsPurged(err) {
		return river.JobCancel(err)
	}
	if err == nil || job.Attempt < job.MaxAttempts {
		return err
	}
	// Nobody may wait for something that does not come.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	return errors.Join(err, w.svc.finish(ctx, job.Args.UploadID, nil, &media.Refusal{
		Code:    "measuring_failed",
		Message: fmt.Sprintf("it could not be measured, and %d attempts failed: the log of the program says why. Upload it again when that is put right", job.Attempt),
	}))
}

// measureSafely makes an error of a panic, so that the last attempt can still say so.
func (s *Service) measureSafely(ctx context.Context, id uuid.UUID) (err error) {
	defer func() {
		if p := recover(); p != nil {
			err = fmt.Errorf("recitation: measure the upload %s: %v", id, p)
		}
	}()
	return s.measure(ctx, id)
}

func (s *Service) measure(ctx context.Context, id uuid.UUID) error {
	u, err := s.q.GetAudioUpload(ctx, id)
	if u, err = staff.Held(u, err, errUploadNotFound); err != nil {
		return err
	}
	if u.State != waiting {
		return nil // done already
	}
	f, err := s.files.Fetch(ctx, storage.Private, u.ObjectKey, u.Bytes)
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()
	a, err := s.meter.Measure(ctx, f.Path())
	if err == nil {
		err = bitRateFits(a.BitRate)
	}
	if no, ok := errors.AsType[*media.Refusal](err); ok {
		s.log.InfoContext(ctx, "an audio file is refused", "upload_id", id, "code", no.Code, "err", errors.Join(no, errors.Unwrap(no)))
		return s.finish(ctx, id, nil, no)
	}
	if err != nil {
		return err
	}
	if a.SHA256 != u.Sha256 || a.Bytes != u.Bytes {
		return fmt.Errorf("recitation: %s is not the file that was uploaded", u.ObjectKey)
	}
	m, err := measuresOf(a)
	if err != nil {
		return err
	}
	return s.finish(ctx, id, m, nil)
}

// finish writes down what was measured or refused. Whoever does that for the last file of a
// request also decides about all of it, in the same transaction, so there is no moment in
// which a Surah has some of the new files and some of the old ones.
func (s *Service) finish(ctx context.Context, id uuid.UUID, measures []byte, no *media.Refusal) error {
	return s.write(ctx, staff.System, func(tx db.Tx) (*staff.Change, error) {
		u, err := tx.GetAudioUpload(ctx, id)
		if u, err = staff.Held(u, err, errUploadNotFound); err != nil {
			return nil, err
		}
		if _, err := lockReciter(ctx, tx, u.ReciterID, catalog.OpenSources); err != nil {
			return nil, err
		}
		batch, err := tx.ListUploadsOfBatch(ctx, u.BatchID)
		if err != nil {
			return nil, err
		}
		at := slices.IndexFunc(batch, func(b sqlcdb.AudioUpload) bool { return b.ID == id })
		if at < 0 {
			return nil, errUploadNotFound // purged while we waited for the lock
		}
		if batch[at].State != waiting {
			return nil, nil // the same job ran twice, or what the Reciter reads was changed
		}
		if no != nil {
			batch[at].State, batch[at].ProblemCode = refused, no.Code
			err = tx.RefuseUpload(ctx, sqlcdb.RefuseUploadParams{ID: id, Code: no.Code, Problem: no.Message})
		} else {
			batch[at].State = measured
			err = tx.SetMeasured(ctx, sqlcdb.SetMeasuredParams{ID: id, Measures: measures})
		}
		if err != nil {
			return nil, err
		}
		if slices.ContainsFunc(batch, func(b sqlcdb.AudioUpload) bool { return b.State == waiting }) {
			return nil, nil
		}
		if slices.ContainsFunc(batch, func(b sqlcdb.AudioUpload) bool { return b.State == refused }) {
			return refuseBatch(ctx, tx, batch)
		}
		return acceptBatch(ctx, tx, batch)
	})
}

const refused = "refused"

// refuseBatch ends what is left of a zip in which a file was refused (ADM-9).
func refuseBatch(ctx context.Context, tx db.Tx, batch []sqlcdb.AudioUpload) (*staff.Change, error) {
	why := map[string]string{}
	first := ""
	for _, b := range batch {
		if b.State == refused {
			if first == "" {
				first = rangeOf(b.AyahFrom, b.AyahTo)
			}
			if len(why) < mostProblems {
				why[rangeOf(b.AyahFrom, b.AyahTo)] = b.ProblemCode
			}
		}
	}
	_, err := tx.RefuseRestOfBatch(ctx, sqlcdb.RefuseRestOfBatchParams{
		BatchID: batch[0].BatchID, Code: "zip_refused", Problem: "nothing is wrong with it, but a zip is taken whole or not at all, and the file for " + first + " in it was refused",
	})
	return &staff.Change{Action: "audio_upload.refuse", Subject: "audio_upload", ID: batch[0].BatchID, Changes: map[string]any{
		"reciter_id": batch[0].ReciterID, "surah": batch[0].SurahID, "files": len(batch), "refused": why,
	}}, err
}

// acceptBatch makes files of the Reciter out of all uploads of a request. Each takes the place
// of the one before, unless something that was uploaded later is there already.
func acceptBatch(ctx context.Context, tx db.Tx, batch []sqlcdb.AudioUpload) (*staff.Change, error) {
	id, n := batch[0].BatchID, int64(len(batch))
	replaced, err := tx.SupersedeByBatch(ctx, id)
	if err != nil {
		return nil, err
	}
	for _, do := range []func(context.Context, uuid.UUID) (int64, error){tx.CreateFilesOfBatch, tx.AcceptBatch} {
		if done, err := do(ctx, id); err != nil {
			return nil, err
		} else if done != n {
			return nil, fmt.Errorf("recitation: %d of the %d files of %s were taken", done, n, id)
		}
	}
	ended, err := tx.EndListeningChecks(ctx, sqlcdb.EndListeningChecksParams{ReciterID: batch[0].ReciterID, SurahID: &batch[0].SurahID})
	if err != nil {
		return nil, err
	}
	// In the same transaction: listeners never get a file that nobody has listened to.
	fell, err := withdrawFallen(ctx, tx, batch[0].ReciterID, &batch[0].SurahID, "it has other files than those that were checked")
	changes := map[string]any{
		"reciter_id": batch[0].ReciterID, "surah": batch[0].SurahID, "files": n, "replaced": replaced, "listening_checks_ended": ended, "surahs_withdrawn": fell,
	}
	if n == 1 {
		changes["ayahs"] = rangeOf(batch[0].AyahFrom, batch[0].AyahTo)
	}
	return &staff.Change{Action: "audio_upload.accept", Subject: "audio_upload", ID: id, Changes: changes}, err
}
