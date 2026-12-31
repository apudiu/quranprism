package catalog

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// Purging takes everything of a Source that declined, or whose terms ended, out of the
// database and both buckets, for good (SRC-19). It is the one way past the rule that nothing
// is deleted. Names stay, and so do the permissions with their documents: they are the proof
// of what we were allowed, and until when.
//
// It has two moments. When it is asked for, the rows go, and from then on nothing can be
// added. The files go in a job, and only when that has found none any more is the Source
// purged. Until then the purge can be asked for again, which starts the job anew, and the
// job of each day does the same for one that got lost.

// hanging is a table whose rows belong to a Source, straight or through others.
type hanging struct {
	table, effect string
	// do is nil where rows stay as they are.
	do func(q *sqlcdb.Queries, ctx context.Context, source uuid.UUID) (int64, error)
}

// hangsOnSource lists all of them, in the order in which they are dealt with. **Whoever adds
// such a table adds it here**, before what it refers to; TestEveryTableOfASourceIsPurged
// finds what is missing.
var hangsOnSource = []hanging{
	{"surah_comparisons", "deleted", purgeTexts((*sqlcdb.Queries).DeleteSurahComparisonsOfSource)},
	{"segments", "deleted", purgeTexts((*sqlcdb.Queries).DeleteSegmentsOfSource)},
	{"import_checks", "deleted", purgeTexts((*sqlcdb.Queries).DeleteImportChecksOfSource)},
	{"text_versions", "deleted", purgeTexts((*sqlcdb.Queries).DeleteTextVersionsOfSource)},
	{"permission_scope", "kept", nil},
	{"permission_records", "withdrawn", (*sqlcdb.Queries).WithdrawRecordsOfSource},
	{"country_blocks", "kept", nil},
	{"editions", "disabled", (*sqlcdb.Queries).DisableEditionsOfSource},
}

// purgeTexts tells the triggers of the texts which Source is purged in this transaction. They
// let nothing else be deleted.
func purgeTexts(do func(*sqlcdb.Queries, context.Context, uuid.UUID) (int64, error)) func(*sqlcdb.Queries, context.Context, uuid.UUID) (int64, error) {
	return func(q *sqlcdb.Queries, ctx context.Context, source uuid.UUID) (int64, error) {
		if err := q.AllowTextPurge(ctx, source); err != nil {
			return 0, err
		}
		return do(q, ctx, source)
	}
}

// TablesOfASource names them, for the test that looks whether one is missing.
func TablesOfASource() []string {
	out := make([]string, len(hangsOnSource))
	for i, h := range hangsOnSource {
		out[i] = h.table
	}
	return out
}

// TextFiles is where the files of an Edition's texts lie. Everything there goes with it.
func TextFiles(edition uuid.UUID) string { return "texts/" + edition.String() + "/" }

// foldersOf are the beginnings of the keys of all files that go, in both buckets.
func foldersOf(ctx context.Context, q *sqlcdb.Queries, source uuid.UUID) ([]string, error) {
	editions, err := q.ListEditionIDsOfSource(ctx, source)
	if err != nil {
		return nil, fmt.Errorf("catalog: editions of a source: %w", err)
	}
	out := make([]string, len(editions))
	for i, id := range editions {
		out[i] = TextFiles(id)
	}
	return out, nil
}

// PurgedTable says what happens to the rows of one table.
type PurgedTable struct {
	Table  string `json:"table" example:"editions"`
	Effect string `json:"effect" enum:"deleted,disabled,withdrawn"`
	Rows   int64  `json:"rows"`
}

// SourcePurge is what a purge does, or would do.
type SourcePurge struct {
	Source SourceView    `json:"source"`
	Tables []PurgedTable `json:"tables"`
	Files  int           `json:"files" doc:"In both buckets."`
	Bytes  int64         `json:"bytes"`
}

// PurgeSourceRequest confirms a purge.
type PurgeSourceRequest struct {
	Slug string `json:"slug" doc:"The slug of the Source once more, typed by whoever does this."`
}

var errOnlyShown = errors.New("this was only a look")

// ShowPurge says what would go. It does all of it and takes it back, so that what is shown
// is what happens.
func (s *Service) ShowPurge(ctx context.Context, source uuid.UUID) (SourcePurge, error) {
	var out SourcePurge
	err := db.InTx(ctx, s.pool, func(tx db.Tx) (err error) {
		if _, out.Tables, err = purgeRows(ctx, tx, source); err != nil {
			return err
		}
		return errOnlyShown
	})
	if !errors.Is(err, errOnlyShown) {
		return SourcePurge{}, err
	}
	if out.Source, err = s.Source(ctx, source); err != nil {
		return SourcePurge{}, err
	}
	folders, err := foldersOf(ctx, s.q, source)
	if err != nil {
		return SourcePurge{}, err
	}
	err = s.eachFile(ctx, folders, func(_ storage.Bucket, o storage.Object) error {
		out.Files++
		out.Bytes += o.Size
		return nil
	})
	return out, storeError(err)
}

// purgeRows wants the Source to be refused or withdrawn: nothing that may still be offered
// is deleted by one mistaken click. The second time it finds nothing to do.
func purgeRows(ctx context.Context, tx db.Tx, source uuid.UUID) (sqlcdb.Source, []PurgedTable, error) {
	row, err := tx.LockSource(ctx, source)
	if row, err = held(row, err, errSourceNotFound); err != nil {
		return row, nil, err
	}
	if row.PurgedAt.Valid {
		return row, nil, errPurged
	}
	if row.State != refused && row.State != withdrawn {
		return row, nil, stateConflict("a Source", row.State)
	}
	tables := []PurgedTable{}
	for _, h := range hangsOnSource {
		if h.do == nil {
			continue
		}
		n, err := h.do(tx.Queries, ctx, source)
		if err != nil {
			return row, nil, fmt.Errorf("catalog: purge %s: %w", h.table, err)
		}
		tables = append(tables, PurgedTable{Table: h.table, Effect: h.effect, Rows: n})
	}
	return row, tables, nil
}

// PurgeSource asks for it: the rows go in one transaction, and the files in a job of that
// transaction. While files are left it can be asked for again.
func (s *Service) PurgeSource(ctx context.Context, who audit.Actor, source uuid.UUID, slug string) (SourceView, error) {
	err := s.write(ctx, who, func(tx db.Tx) (*change, error) {
		before, tables, err := purgeRows(ctx, tx, source)
		if err != nil {
			return nil, err
		}
		if slug != before.Slug {
			return nil, errSlugMismatch
		}
		if err := s.queueOnce(ctx, tx, PurgeFilesArgs{SourceID: source}); err != nil {
			return nil, err
		}
		if before.PurgeAskedAt.Valid {
			return &change{action: "source.purge_again", subject: "source", id: source, changes: map[string]any{"slug": slug}}, nil
		}
		after, err := tx.AskForSourcePurge(ctx, source)
		if err != nil {
			return nil, err
		}
		c, err := changed("source.purge", "source", source, before, after)
		if err != nil {
			return nil, err
		}
		c.changes["slug"], c.changes["tables"] = slug, tables
		return c, nil
	})
	if err != nil {
		return SourceView{}, err
	}
	return s.Source(ctx, source)
}

// queueOnce puts a job into the queue, unless one is there that is about to run or runs. One
// that failed and waits, for hours at the end, holds nobody up.
func (s *Service) queueOnce(ctx context.Context, tx db.Tx, args river.JobArgs) error {
	_, err := s.jobs.InsertTx(ctx, tx.Pgx, args, &river.InsertOpts{UniqueOpts: river.UniqueOpts{
		ByArgs: true,
		ByState: []rivertype.JobState{
			rivertype.JobStateAvailable, rivertype.JobStatePending, rivertype.JobStateRunning, rivertype.JobStateScheduled,
		},
	}})
	if err != nil {
		return fmt.Errorf("catalog: queue %s: %w", args.Kind(), err)
	}
	return nil
}

// RestartPurges starts the job of every purge that is not finished: River gives a job up
// after its last attempt, and a database that was restored has lost those since.
func (s *Service) RestartPurges(ctx context.Context) error {
	return db.InTx(ctx, s.pool, func(tx db.Tx) error {
		sources, err := tx.ListUnfinishedPurges(ctx)
		if err != nil {
			return fmt.Errorf("catalog: unfinished purges: %w", err)
		}
		for _, id := range sources {
			s.log.WarnContext(ctx, "the purge of a source is not finished", "source_id", id)
			if err := s.queueOnce(ctx, tx, PurgeFilesArgs{SourceID: id}); err != nil {
				return err
			}
		}
		return nil
	})
}

// PurgeFilesArgs is the job that deletes the files of a purged Source.
type PurgeFilesArgs struct {
	SourceID uuid.UUID `json:"source_id"`
}

// Kind names the job in the queue.
func (PurgeFilesArgs) Kind() string { return "source_purge_files" }

type purgeFilesWorker struct {
	river.WorkerDefaults[PurgeFilesArgs]
	svc *Service
}

func (w *purgeFilesWorker) Work(ctx context.Context, job *river.Job[PurgeFilesArgs]) error {
	return w.svc.purgeFiles(ctx, job.Args.SourceID)
}

func (w *purgeFilesWorker) Timeout(*river.Job[PurgeFilesArgs]) time.Duration { return 30 * time.Minute }

// purgeFiles may run as often as it likes: it removes what is still there. Only when it then
// finds no file at all is the Source purged.
func (s *Service) purgeFiles(ctx context.Context, source uuid.UUID) error {
	row, err := s.q.GetSource(ctx, source)
	if err != nil {
		return fmt.Errorf("catalog: purge files: %w", err)
	}
	if !row.PurgeAskedAt.Valid {
		return river.JobCancel(fmt.Errorf("catalog: nobody asked to purge the source %s", source))
	}
	folders, err := foldersOf(ctx, s.q, source)
	if err != nil {
		return err
	}
	if err := s.eachFile(ctx, folders, func(b storage.Bucket, o storage.Object) error {
		return s.files.Delete(ctx, b, o.Key)
	}); err != nil {
		return err
	}
	if err := s.eachFile(ctx, folders, func(_ storage.Bucket, o storage.Object) error {
		return fmt.Errorf("catalog: %s is still there", o.Key)
	}); err != nil {
		return err
	}
	return s.write(ctx, audit.Actor{Kind: audit.KindSystem}, func(tx db.Tx) (*change, error) {
		after, err := tx.FinishSourcePurge(ctx, source)
		if db.IsNoRows(err) { // another run was first
			return nil, nil
		}
		if err != nil {
			return nil, fmt.Errorf("catalog: finish the purge: %w", err)
		}
		return changed("source.purge_finished", "source", source, row, after)
	})
}

// eachFile begins with the public bucket: what everybody can get goes first.
func (s *Service) eachFile(ctx context.Context, folders []string, fn func(storage.Bucket, storage.Object) error) error {
	for _, bucket := range []storage.Bucket{storage.Public, storage.Private} {
		for _, folder := range folders {
			for o, err := range s.files.List(ctx, bucket, folder) {
				if err != nil {
					return err
				}
				if err := fn(bucket, o); err != nil {
					return err
				}
			}
		}
	}
	return nil
}
