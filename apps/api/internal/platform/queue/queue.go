// Package queue owns the River clients. River keeps its jobs in Postgres: InsertTx puts a
// job into the transaction that causes it, so there is never one without the other.
//
// Every process can put jobs in. serve:worker does them. The periodic ones are queued by
// whichever started client is the elected leader, so all of them get the same list.
package queue

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivertype"
)

// Client is River's client for our kind of transaction.
type Client = river.Client[pgx.Tx]

// Jobs is what one module gives to the queue, through the fx group "jobs".
type Jobs struct {
	Register func(*river.Workers)
	Periodic []*river.PeriodicJob
}

// A process that is told to stop takes no new job and lets the running ones end for SoftStop.
// Then their context ends, and River puts them back for another worker. That is no failure and
// uses up no attempt, so a job that never ends in time is tried for ever.
// Together these have to stay below the grace period of Kubernetes, which is 30 seconds.
const (
	SoftStop   = 20 * time.Second
	StopMargin = 5 * time.Second
)

// A worker that is killed leaves its jobs marked as running. After RescueAfter somebody else
// takes them, so no job may run that long: at LongestJob its context ends. A job that needs
// more says so with Timeout() on its worker, and is then rescued only after that time. Never
// answer -1 there: such a job is lost with its worker.
const (
	LongestJob  = 9 * time.Minute
	RescueAfter = 10 * time.Minute
)

// NewInsertOnly is the client that puts jobs in and does none.
func NewInsertOnly(pool *pgxpool.Pool, log *slog.Logger) (*Client, error) {
	c, err := river.NewClient(riverpgxv5.New(pool), &river.Config{Logger: log.With("subsystem", "river")})
	if err != nil {
		return nil, fmt.Errorf("queue: new client: %w", err)
	}
	return c, nil
}

type runningClient struct{ *Client }

func newRunning(pool *pgxpool.Pool, log *slog.Logger, jobs []Jobs, queues map[string]river.QueueConfig) (runningClient, error) {
	workers := river.NewWorkers()
	var periodic []*river.PeriodicJob
	for _, j := range jobs {
		j.Register(workers)
		periodic = append(periodic, j.Periodic...)
	}
	c, err := river.NewClient(riverpgxv5.New(pool), &river.Config{
		Logger:               log.With("subsystem", "river"),
		Queues:               queues,
		Workers:              workers,
		PeriodicJobs:         periodic,
		SoftStopTimeout:      SoftStop,
		JobTimeout:           LongestJob,
		RescueStuckJobsAfter: RescueAfter,
		ErrorHandler:         failures{log},
		Middleware:           Discreet(),
	})
	if err != nil {
		return runningClient{}, fmt.Errorf("queue: new running client: %w", err)
	}
	return runningClient{c}, nil
}

func (c runningClient) start(ctx context.Context) error {
	if err := c.Start(context.WithoutCancel(ctx)); err != nil {
		return fmt.Errorf("queue: start: %w", err)
	}
	return nil
}

// failures writes failed attempts to the log as errors. River itself calls them information.
type failures struct{ log *slog.Logger }

func (f failures) HandleError(ctx context.Context, job *rivertype.JobRow, err error) *river.ErrorHandlerResult {
	f.log.ErrorContext(ctx, "job failed", "kind", job.Kind, "job_id", job.ID, "attempt", job.Attempt, "of", job.MaxAttempts, "err", err)
	return nil
}

func (f failures) HandlePanic(ctx context.Context, job *rivertype.JobRow, panicked any, trace string) *river.ErrorHandlerResult {
	f.log.ErrorContext(ctx, "job panicked", "kind", job.Kind, "job_id", job.ID, "attempt", job.Attempt, "panic", panicked, "trace", trace)
	return nil
}

// Once puts a job into the queue in a transaction, unless one with the same arguments is
// there that is about to run or runs. One that failed and waits, for hours at the end, holds
// nobody up.
func Once(ctx context.Context, c *Client, tx pgx.Tx, args river.JobArgs) error {
	return OnceEach(ctx, c, tx, []river.JobArgs{args})
}

// OnceEach is Once for many jobs, in one go.
func OnceEach(ctx context.Context, c *Client, tx pgx.Tx, jobs []river.JobArgs) error {
	if len(jobs) == 0 {
		return nil
	}
	many := make([]river.InsertManyParams, len(jobs))
	for i, args := range jobs {
		many[i] = river.InsertManyParams{Args: args, InsertOpts: onceAtATime()}
	}
	if _, err := c.InsertManyTx(ctx, tx, many); err != nil {
		return fmt.Errorf("queue: %s: %w", jobs[0].Kind(), err)
	}
	return nil
}

func onceAtATime() *river.InsertOpts {
	return &river.InsertOpts{UniqueOpts: river.UniqueOpts{
		ByArgs: true,
		ByState: []rivertype.JobState{
			rivertype.JobStateAvailable, rivertype.JobStatePending, rivertype.JobStateRunning, rivertype.JobStateScheduled,
		},
	}}
}

// EachFewMinutes is a job for what has to be known within five minutes. The next one is queued
// at its time whatever became of the last: that of a killed worker counts as running until
// RescueAfter, so waiting for it would take too long. A job that must not run twice at once
// has to see to that itself. A leader that starts queues one too, once a minute at most: the
// longest wait is then an interval, a new leader and one more interval.
func EachFewMinutes(args river.JobArgs) *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(2*time.Minute), func() (river.JobArgs, *river.InsertOpts) {
		return args, &river.InsertOpts{UniqueOpts: river.UniqueOpts{ByPeriod: time.Minute}}
	}, &river.PeriodicJobOpts{ID: args.Kind(), RunOnStart: true})
}

// Hourly is a job for every hour, and for when a leader starts. It is queued once an hour.
func Hourly(args river.JobArgs) *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(time.Hour), func() (river.JobArgs, *river.InsertOpts) {
		return args, &river.InsertOpts{UniqueOpts: river.UniqueOpts{ByPeriod: time.Hour}}
	}, &river.PeriodicJobOpts{ID: args.Kind(), RunOnStart: true})
}

// Daily is a job for every day at this hour (UTC). It is also queued when a leader starts,
// because a leader that was not there at that hour cannot know that it missed one. The
// second one of a day is not taken.
func Daily(hour int, args river.JobArgs) *river.PeriodicJob {
	return river.NewPeriodicJob(dailyAt(hour), func() (river.JobArgs, *river.InsertOpts) {
		return args, &river.InsertOpts{UniqueOpts: river.UniqueOpts{ByPeriod: 24 * time.Hour}}
	}, &river.PeriodicJobOpts{ID: args.Kind(), RunOnStart: true})
}

type dailyAt int

func (h dailyAt) Next(now time.Time) time.Time {
	now = now.UTC()
	next := time.Date(now.Year(), now.Month(), now.Day(), int(h), 0, 0, 0, time.UTC)
	if !next.After(now) {
		next = next.AddDate(0, 0, 1)
	}
	return next
}
