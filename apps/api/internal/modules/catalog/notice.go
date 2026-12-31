package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/riverqueue/river"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
)

// noticeDays is how long before its end staff hear of a permission (ADM-16).
const noticeDays = 60

const actionEnding = "permission_record.ending"

// PermissionNoticeArgs is the job of each day: about permissions, and purges that got stuck.
type PermissionNoticeArgs struct{}

// Kind names the job in the queue.
func (PermissionNoticeArgs) Kind() string { return "permission_notice" }

type permissionNoticeWorker struct {
	river.WorkerDefaults[PermissionNoticeArgs]
	svc *Service
}

func (w *permissionNoticeWorker) Work(ctx context.Context, _ *river.Job[PermissionNoticeArgs]) error {
	return errors.Join(w.svc.RestartPurges(ctx), w.svc.NoticePermissions(ctx))
}

// NoticePermissions tells the log and, once a day, the audit log which permissions end soon.
// And since a permission that ran out ends offers without anybody changing anything, this is
// also where Withdrawals hears of it.
func (s *Service) NoticePermissions(ctx context.Context) error {
	return db.InTx(ctx, s.pool, func(tx db.Tx) error {
		if err := s.withdrawals.Check(ctx, tx); err != nil {
			return fmt.Errorf("catalog: withdrawals: %w", err)
		}
		if err := tx.LockPermissionNotice(ctx); err != nil {
			return fmt.Errorf("catalog: lock: %w", err)
		}
		within := int32(noticeDays)
		rows, err := tx.ListPermissionRecords(ctx, sqlcdb.ListPermissionRecordsParams{EndingWithin: &within, PageLimit: 1000})
		if err != nil || len(rows) == 0 {
			return err
		}
		ending := make([]map[string]any, len(rows))
		for i, r := range rows {
			p := r.PermissionRecordList
			ending[i] = map[string]any{"permission_record_id": p.ID, "source": r.SourceSlug, "days_left": p.DaysLeft, "ending": json.RawMessage(p.Ending)}
		}
		s.log.WarnContext(ctx, "permissions end soon", "count", rows[0].Total, "within_days", noticeDays, "records", ending)
		done, err := tx.WasNoticedToday(ctx, actionEnding)
		if err != nil || done {
			return err
		}
		return s.audit.RecordTx(ctx, tx.Queries, audit.Params{
			Actor: audit.Actor{Kind: audit.KindSystem}, Action: actionEnding, SubjectType: "permission_record",
			Changes: map[string]any{"within_days": noticeDays, "records": ending},
		})
	})
}

func jobs(s *Service) queue.Jobs {
	return queue.Jobs{
		Register: func(w *river.Workers) {
			river.AddWorker(w, &purgeFilesWorker{svc: s})
			river.AddWorker(w, &permissionNoticeWorker{svc: s})
			river.AddWorker(w, &textImportWorker{svc: s})
			river.AddWorker(w, &textCheckWorker{svc: s})
		},
		// An hour into the day by which permissions are counted, so that no clock that is a
		// little slow still says yesterday.
		Periodic: []*river.PeriodicJob{queue.Daily(1, PermissionNoticeArgs{}), queue.Daily(3, TextCheckArgs{})},
	}
}
