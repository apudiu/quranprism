// Package privacy does what people may ask of us about their data (docs/prd/privacy.md): it
// makes a copy of it (PRV-1), lets them leave (PRV-4), erases them everywhere (PRV-5), and
// deletes each day what was kept long enough. Where the data is, the modules say themselves,
// through internal/personal.
package privacy

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/fx"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/acl"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/auth"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
)

// Clock says what time it is. Tests set it: nobody waits for 30 days.
type Clock struct {
	Machine func() time.Time     // of this process
	Ahead   func() time.Duration // how far every clock is ahead of the real time
}

// Probe hears of each step that a job has done. Only tests have one, to kill the job there.
type Probe func(step string)

// Service holds the rules.
type Service struct {
	pool  *pgxpool.Pool
	q     *sqlcdb.Queries
	all   *personal.All
	old   []personal.Old
	auth  *auth.Service
	acl   *acl.Service
	audit *audit.Service
	files *storage.Store
	mail  mailer.Mailer
	jobs  *queue.Client
	guard *httpmw.Guard
	post  post
	clock Clock
	probe Probe
	log   *slog.Logger
}

type serviceIn struct {
	fx.In

	Pool  *pgxpool.Pool
	Q     *sqlcdb.Queries
	All   *personal.All
	Old   []personal.Old `group:"old_data"`
	Auth  *auth.Service
	ACL   *acl.Service
	Audit *audit.Service
	Files *storage.Store
	Mail  mailer.Mailer
	Jobs  *queue.Client
	Guard *httpmw.Guard
	Post  post
	Clock Clock
	Probe Probe `optional:"true"`
	Log   *slog.Logger
}

// NewService is the fx constructor.
func NewService(in serviceIn) *Service {
	if in.Probe == nil {
		in.Probe = func(string) {}
	}
	return &Service{
		pool: in.Pool, q: in.Q, all: in.All, old: in.Old, auth: in.Auth, acl: in.ACL, audit: in.Audit, files: in.Files,
		mail: in.Mail, jobs: in.Jobs, guard: in.Guard, post: in.Post, clock: in.Clock, probe: in.Probe, log: in.Log.With("module", "privacy"),
	}
}

// now is as exact as the database keeps it, so that what was written compares as equal.
func (s *Service) now() time.Time {
	return s.clock.Machine().Add(s.clock.Ahead()).UTC().Truncate(time.Microsecond)
}

// databaseNow is for whatever deletes for good. All processes share that clock: one machine whose
// clock is wrong would otherwise erase everybody who is leaving, long before their 30 days.
func (s *Service) databaseNow(ctx context.Context) (time.Time, error) {
	now, err := s.q.DatabaseTime(ctx)
	if err != nil {
		return now, fmt.Errorf("privacy: ask the database for the time: %w", err)
	}
	return now.Add(s.clock.Ahead()).UTC(), nil
}
