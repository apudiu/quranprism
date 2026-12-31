package privacy

import (
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

const (
	oneCopyIn = 24 * time.Hour // S90
	linkFor   = 5 * time.Minute
	// Nobody comes near it: a person with 10,000 bookmarks and full notes has 30 MB before it is packed.
	maxArchive = 1 << 30
	// A copy that is not there after so long is not coming any more, whatever became of its job.
	// All tries together take less than an hour.
	givenUpAfter = 24 * time.Hour
	// orphanAfter is longer than a job needs from storing a file to writing down its key.
	orphanAfter = 2 * time.Hour

	// folder in the private bucket. Below it is the id of the request, and then a name for each
	// try, so that two tries never meet. No key names a person.
	folder = "exports/"
)

func folderOf(export uuid.UUID) string { return folder + export.String() + "/" }

// view is what somebody sees of their requests, which come newest first.
func view(rows []sqlcdb.DataExport, now time.Time) *DataExport {
	out := &DataExport{State: "none", CanAsk: true}
	if len(rows) == 0 {
		return out
	}
	last := rows[0]
	out.State, out.RequestedAt = last.State, &last.RequestedAt
	switch {
	case last.State == "preparing" && !givenUp(last, now):
		out.CanAsk = false
	case last.State == "preparing":
		out.State = "failed"
	case last.State == "ready" && !last.ExpiresAt.Time.After(now):
		out.State = "expired" // the file goes within minutes
	}
	if out.State != "failed" && out.CanAsk && now.Sub(last.RequestedAt) < oneCopyIn {
		next := last.RequestedAt.Add(oneCopyIn)
		out.CanAsk, out.NextAt = false, &next
	}
	if f := toFetch(rows, now); f != nil {
		out.File = &DataExportFile{ReadyAt: f.ReadyAt.Time, ExpiresAt: f.ExpiresAt.Time, Bytes: *f.Bytes}
	}
	return out
}

func givenUp(r sqlcdb.DataExport, now time.Time) bool { return now.Sub(r.RequestedAt) >= givenUpAfter }

// toFetch is the newest copy that is there, or nil.
func toFetch(rows []sqlcdb.DataExport, now time.Time) *sqlcdb.DataExport {
	i := slices.IndexFunc(rows, func(r sqlcdb.DataExport) bool { return r.State == "ready" && r.ExpiresAt.Time.After(now) })
	if i < 0 {
		return nil
	}
	return &rows[i]
}

// Export says how far the copy of somebody's data is.
func (s *Service) Export(ctx context.Context, id uuid.UUID) (*DataExport, error) {
	rows, err := s.q.ListDataExportsOfUser(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("privacy: list exports: %w", err)
	}
	return view(rows, s.now()), nil
}

// RequestExport asks for a copy: one at a time, and one in 24 hours. One that failed does not
// count.
func (s *Service) RequestExport(ctx context.Context, id uuid.UUID) (*DataExport, error) {
	now := s.now()
	err := db.InTx(ctx, s.pool, func(tx db.Tx) error {
		account, err := tx.LockUser(ctx, id)
		if db.IsNoRows(err) || err == nil && account.DeletionRequestedAt.Valid {
			return httperr.Unauthorized() // a moment ago, on another device
		}
		if err != nil {
			return fmt.Errorf("privacy: lock user: %w", err)
		}
		rows, err := tx.ListDataExportsOfUser(ctx, id)
		if err != nil {
			return fmt.Errorf("privacy: list exports: %w", err)
		}
		switch v := view(rows, now); {
		case v.NextAt != nil:
			return copyTooSoon(v.NextAt.Sub(now))
		case !v.CanAsk:
			return errCopyRunning
		}
		if len(rows) > 0 && rows[0].State == "preparing" {
			if _, err := tx.FailDataExport(ctx, rows[0].ID); err != nil {
				return fmt.Errorf("privacy: give up export: %w", err)
			}
		}
		row, err := tx.CreateDataExport(ctx, sqlcdb.CreateDataExportParams{UserID: id, RequestedAt: now})
		if err != nil {
			return fmt.Errorf("privacy: create export: %w", err)
		}
		if _, err := s.jobs.InsertTx(ctx, tx.Pgx, exportArgs{ExportID: row.ID}, nil); err != nil {
			return fmt.Errorf("privacy: queue export: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.Export(ctx, id)
}

// ExportLink is an address for the newest copy of the person who asks. It works without a
// session, so it lasts only as long as a browser needs to begin.
func (s *Service) ExportLink(ctx context.Context, id uuid.UUID) (*DataExportLink, error) {
	rows, err := s.q.ListDataExportsOfUser(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("privacy: list exports: %w", err)
	}
	now := s.now()
	f := toFetch(rows, now)
	if f == nil {
		return nil, errNoCopy
	}
	url, err := s.files.SignedURL(ctx, *f.ObjectKey, linkFor, "quranprism-"+f.ReadyAt.Time.UTC().Format(time.DateOnly)+".zip")
	if err != nil {
		return nil, err
	}
	return &DataExportLink{URL: url, ExpiresAt: now.Add(linkFor)}, nil
}

// makeExport may run twice, also at the same time: each run has a key of its own, and only one
// of them gets it into the row.
func (s *Service) makeExport(ctx context.Context, id uuid.UUID) error {
	row, err := s.q.GetDataExport(ctx, id)
	if db.IsNoRows(err) || err == nil && row.State != "preparing" {
		return nil // erased meanwhile, or done
	}
	if err != nil {
		return fmt.Errorf("privacy: read export: %w", err)
	}
	file, err := s.archive(ctx, row.UserID)
	if errors.Is(err, errNoSuchPerson) {
		return nil
	}
	if err != nil {
		return err
	}
	defer func() { _ = file.Close() }()
	s.probe("copy written")

	key := folderOf(id) + uuid.NewString() + ".zip"
	if err := s.files.Put(ctx, storage.Private, key, file, storage.PutOptions{ContentType: "application/zip", CacheControl: "private, no-store"}); err != nil {
		return err
	}
	s.probe("copy stored")
	kept, err := s.keepExport(ctx, row, key, file.Size)
	if err != nil {
		return err // whether it was kept or not: tidyExports removes a file that no row names
	}
	s.probe("copy kept")
	if !kept {
		return s.files.Delete(context.WithoutCancel(ctx), storage.Private, key)
	}
	return nil
}

func (s *Service) keepExport(ctx context.Context, row sqlcdb.DataExport, key string, size int64) (kept bool, err error) {
	now := s.now()
	until := now.Add(personal.CopyOfData)
	err = db.InTx(ctx, s.pool, func(tx db.Tx) error {
		if _, err := tx.LockUser(ctx, row.UserID); db.IsNoRows(err) {
			return nil
		} else if err != nil {
			return fmt.Errorf("privacy: lock user: %w", err)
		}
		n, err := tx.FinishDataExport(ctx, sqlcdb.FinishDataExportParams{ID: row.ID, ObjectKey: key, Bytes: size, ReadyAt: now, ExpiresAt: until})
		if err != nil {
			return fmt.Errorf("privacy: finish export: %w", err)
		}
		if n == 0 {
			return nil
		}
		others, err := tx.EndOtherDataExports(ctx, sqlcdb.EndOtherDataExportsParams{UserID: row.UserID, Keep: row.ID, Now: now})
		if err != nil {
			return fmt.Errorf("privacy: end other exports: %w", err)
		}
		for _, id := range others {
			if _, err := s.jobs.InsertTx(ctx, tx.Pgx, removeArgs{ExportID: id}, nil); err != nil {
				return fmt.Errorf("privacy: queue removal: %w", err)
			}
		}
		if _, err := s.jobs.InsertTx(ctx, tx.Pgx, removeArgs{ExportID: row.ID}, &river.InsertOpts{ScheduledAt: until}); err != nil {
			return fmt.Errorf("privacy: queue removal: %w", err)
		}
		kept = true
		return s.post.send(ctx, tx, copyReady, row.UserID)
	})
	return kept && err == nil, err
}

// archive writes the copy to the disk of this machine.
func (s *Service) archive(ctx context.Context, person uuid.UUID) (*storage.File, error) {
	r, w := io.Pipe()
	go func() { _ = w.CloseWithError(s.writeArchive(ctx, person, w)) }()
	f, err := storage.Receive(r, maxArchive)
	_ = r.Close() // or the writer waits for ever when the disk is full
	return f, err
}

// giveUp says that a copy will not come, in the settings and by mail.
func (s *Service) giveUp(ctx context.Context, export uuid.UUID) error {
	return db.InTx(ctx, s.pool, func(tx db.Tx) error {
		row, err := tx.GetDataExport(ctx, export)
		if err == nil {
			_, err = tx.LockUser(ctx, row.UserID)
		}
		var person uuid.UUID
		if err == nil {
			person, err = tx.FailDataExport(ctx, export)
		}
		if db.IsNoRows(err) {
			return nil // it came after all, or the person is gone
		}
		if err != nil {
			return fmt.Errorf("privacy: give up export: %w", err)
		}
		return s.post.send(ctx, tx, copyFailed, person)
	})
}

// removeExport takes a copy out of the store when its time is over. The row says so only when
// the file is gone.
func (s *Service) removeExport(ctx context.Context, id uuid.UUID) error {
	row, err := s.q.GetDataExport(ctx, id)
	if db.IsNoRows(err) || err == nil && row.State != "ready" {
		return nil
	}
	if err != nil {
		return fmt.Errorf("privacy: read export: %w", err)
	}
	if left := row.ExpiresAt.Time.Sub(s.now()); left > 0 {
		return river.JobSnooze(left)
	}
	if err := s.removeFiles(ctx, id); err != nil {
		return err
	}
	s.probe("copy removed")
	if err := s.q.DataExportIsGone(ctx, id); err != nil {
		return fmt.Errorf("privacy: note removal: %w", err)
	}
	return nil
}

func (s *Service) removeFiles(ctx context.Context, export uuid.UUID) error {
	for o, err := range s.files.List(ctx, storage.Private, folderOf(export)) {
		if err != nil {
			return err
		}
		if err := s.files.Delete(ctx, storage.Private, o.Key); err != nil {
			return err
		}
	}
	return nil
}

// tidyExports puts right what a lost job has left.
func (s *Service) tidyExports(ctx context.Context) error {
	return errors.Join(s.removeEnded(ctx), s.giveUpStuck(ctx), s.removeOrphans(ctx))
}

// removeEnded is for copies whose time is over.
func (s *Service) removeEnded(ctx context.Context) error {
	ended, err := s.q.ListEndedDataExports(ctx, s.now())
	if err != nil {
		return fmt.Errorf("privacy: list ended exports: %w", err)
	}
	for _, id := range ended {
		if err := s.removeExport(ctx, id); err != nil {
			return err
		}
	}
	return nil
}

// giveUpStuck is for requests that nothing works on any more.
func (s *Service) giveUpStuck(ctx context.Context) error {
	stuck, err := s.q.ListStuckDataExports(ctx, s.now().Add(-givenUpAfter))
	if err != nil {
		return fmt.Errorf("privacy: list stuck exports: %w", err)
	}
	for _, id := range stuck {
		s.log.ErrorContext(ctx, "a copy of somebody's data was never finished", "export_id", id)
		if err := s.giveUp(ctx, id); err != nil {
			return err
		}
	}
	return nil
}

// removeOrphans is for files that no row names: a worker was killed after it stored one, or the
// person was erased just then.
func (s *Service) removeOrphans(ctx context.Context) error {
	for o, err := range s.files.List(ctx, storage.Private, folder) {
		if err != nil {
			return err
		}
		if s.now().Sub(o.Modified) < orphanAfter {
			continue
		}
		wanted, err := s.q.IsFileOfDataExport(ctx, o.Key)
		if err != nil {
			return fmt.Errorf("privacy: find export of a file: %w", err)
		}
		if wanted {
			continue
		}
		s.log.WarnContext(ctx, "a copy that belongs to no request is removed", "key", o.Key)
		if err := s.files.Delete(ctx, storage.Private, o.Key); err != nil {
			return err
		}
	}
	return nil
}
