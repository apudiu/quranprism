// Package catalog holds what there is to listen to, and whether we may: the languages, the
// Sources and what each allows us in writing, translators and their editions, and what is
// blocked in which country (docs/prd/sources.md, translation.md). Only staff come here; what
// listeners get is decided in SQL, in one place, on top of the function permissions_for.
package catalog

import (
	"context"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// Withdrawals is told about every change that could end an offer, in the transaction of the
// change. It then finds the playlists that lost something, and tells their owners (PL-21).
type Withdrawals interface {
	Check(ctx context.Context, tx db.Tx) error
}

// NoPlaylists stands there until there are playlists.
type NoPlaylists struct{}

func (NoPlaylists) Check(context.Context, db.Tx) error { return nil }

// Service is the only one that writes to the tables of the catalog.
type Service struct {
	q           *sqlcdb.Queries
	pool        *pgxpool.Pool
	audit       *audit.Service
	files       *storage.Store
	jobs        *queue.Client
	withdrawals Withdrawals
	log         *slog.Logger
}

// NewService is the fx constructor.
func NewService(q *sqlcdb.Queries, pool *pgxpool.Pool, auditSvc *audit.Service, files *storage.Store,
	jobs *queue.Client, withdrawals Withdrawals, log *slog.Logger,
) *Service {
	return &Service{q: q, pool: pool, audit: auditSvc, files: files, jobs: jobs, withdrawals: withdrawals, log: log}
}

// change is what the audit log gets to know about a write.
type change struct {
	action, subject string // "source.approve", "source"
	id              uuid.UUID
	changes         map[string]any
}

// write is the only way in which this module changes anything, so that no change is without
// its row in the audit log (ADM-12), and none goes unnoticed by Withdrawals. Without a
// change from fn, nothing happened.
func (s *Service) write(ctx context.Context, who audit.Actor, fn func(tx db.Tx) (*change, error)) error {
	err := db.InTx(ctx, s.pool, func(tx db.Tx) error {
		c, err := fn(tx)
		if err != nil || c == nil {
			return err
		}
		if err := s.audit.RecordTx(ctx, tx.Queries, audit.Params{
			Actor: who, Action: c.action, SubjectType: c.subject, SubjectID: &c.id, Changes: c.changes,
		}); err != nil {
			return err
		}
		if err := s.withdrawals.Check(ctx, tx); err != nil {
			return fmt.Errorf("catalog: withdrawals: %w", err)
		}
		return nil
	})
	if e := byConstraint[db.BrokenConstraint(err)]; e != nil {
		return e
	}
	return err
}
