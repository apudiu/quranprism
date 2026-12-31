package queue

import (
	"log/slog"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"go.uber.org/fx"
)

// Module provides the *Client that puts jobs into the queue, in every process.
var Module = fx.Module("queue",
	fx.Provide(NewInsertOnly),
)

// Worker does the jobs.
var Worker = running(map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: 10}})

// Cron does no job. River only starts a client that has a queue, so it watches one that
// nothing is ever put into; what it is there for is to be elected and to queue what is due
// even while no worker is up.
var Cron = running(map[string]river.QueueConfig{"cron_idle": {MaxWorkers: 1}})

type runningIn struct {
	fx.In

	Pool *pgxpool.Pool
	Log  *slog.Logger
	Jobs []Jobs `group:"jobs"`
}

func running(queues map[string]river.QueueConfig) fx.Option {
	return fx.Options(
		// More than SoftStop, so that jobs which are cut short can still be written back.
		fx.StopTimeout(SoftStop+StopMargin),
		fx.Invoke(func(lc fx.Lifecycle, in runningIn) error {
			c, err := newRunning(in.Pool, in.Log, in.Jobs, queues)
			if err != nil {
				return err
			}
			// Start detaches from the context itself: that of OnStart ends once all have started.
			lc.Append(fx.Hook{OnStart: c.start, OnStop: c.Stop})
			return nil
		}),
	)
}
