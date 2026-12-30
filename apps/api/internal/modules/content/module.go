package content

import (
	"context"
	"time"

	"github.com/riverqueue/river"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Module wires the content package into the fx graph.
var Module = fx.Module("content",
	fx.Provide(
		NewService,
		NewHandler,
		fx.Annotate(
			func(h *Handler) router.Registrar { return h },
			fx.ResultTags(`group:"routes"`),
		),
		fx.Annotate(jobs, fx.ResultTags(`group:"jobs"`)),
	),
)

// CheckOnStart checks the text before the process goes on to start. The API uses it ahead
// of its listener, so that it is not ready before it knows what it may serve.
func CheckOnStart(lc fx.Lifecycle, s *Service) {
	lc.Append(fx.Hook{OnStart: s.Check})
}

// CheckArgs is the job that checks the text.
type CheckArgs struct{}

// Kind names the job in the queue.
func (CheckArgs) Kind() string { return "content_check" }

type checkWorker struct {
	river.WorkerDefaults[CheckArgs]
	svc *Service
}

func (w *checkWorker) Work(ctx context.Context, _ *river.Job[CheckArgs]) error {
	return w.svc.Check(ctx)
}

func (w *checkWorker) Timeout(*river.Job[CheckArgs]) time.Duration { return 5 * time.Minute }

func jobs(s *Service) queue.Jobs {
	return queue.Jobs{
		Register: func(w *river.Workers) { river.AddWorker(w, &checkWorker{svc: s}) },
		Periodic: []*river.PeriodicJob{queue.Daily(3, CheckArgs{})},
	}
}
