// Package recitation holds the voices and their files: who reads what, how we know that a
// human read it, and which file is which Ayah of which text (docs/prd/recitation.md, ADR
// 0002). Only staff come here. A file is stored as it came and never changed, and nobody can
// put it to a text that it was not read from.
package recitation

import (
	"context"
	"log/slog"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/modules/staff"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// Service is the only one that writes to the tables of the recitations.
type Service struct {
	q           *sqlcdb.Queries
	pool        *pgxpool.Pool
	audit       *audit.Service
	catalog     *catalog.Service
	files       *storage.Store
	jobs        *queue.Client
	meter       *media.Meter // only jobs use it: the API has no ffmpeg
	withdrawals catalog.Withdrawals
	log         *slog.Logger
}

// NewService is the fx constructor.
func NewService(q *sqlcdb.Queries, pool *pgxpool.Pool, auditSvc *audit.Service, catalogSvc *catalog.Service, files *storage.Store,
	jobs *queue.Client, meter *media.Meter, withdrawals catalog.Withdrawals, log *slog.Logger,
) *Service {
	return &Service{q: q, pool: pool, audit: auditSvc, catalog: catalogSvc, files: files, jobs: jobs, meter: meter, withdrawals: withdrawals, log: log}
}

// write is the only way in which this module changes what staff see, so that no change is
// without its row in the audit log (ADM-12), and none goes unnoticed by Withdrawals.
func (s *Service) write(ctx context.Context, who audit.Actor, fn func(tx db.Tx) (*staff.Change, error)) error {
	return staff.Writer{Pool: s.pool, Audit: s.audit, Then: s.withdrawals.Check, Refusals: byConstraint}.Write(ctx, who, fn)
}

type openSources func(ctx context.Context, tx db.Tx, missing error, ids ...uuid.UUID) error

// lockReciter holds the Sources that a Reciter hangs on, and then its row. Whatever belongs
// to a Reciter is written while they are held: a purge of one of them takes all of it.
func lockReciter(ctx context.Context, tx db.Tx, id uuid.UUID, open openSources) (sqlcdb.Reciter, error) {
	sources, err := tx.ListSourcesOfReciter(ctx, id) // which never change
	if err != nil {
		return sqlcdb.Reciter{}, err
	}
	if len(sources) == 0 {
		return sqlcdb.Reciter{}, errReciterNotFound
	}
	if err := open(ctx, tx, errReciterNotFound, sources...); err != nil {
		return sqlcdb.Reciter{}, err
	}
	return tx.LockReciter(ctx, id)
}

func isArabic(r sqlcdb.Reciter) bool { return !r.EditionID.Valid }
