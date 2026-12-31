package recitation

import (
	"github.com/riverqueue/river"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Module wires the recitation package into the fx graph.
var Module = fx.Module("recitation",
	fx.Provide(
		NewService,
		NewHandler,
		fx.Annotate(
			func(h *Handler) router.Registrar { return h },
			fx.ResultTags(`group:"routes"`),
		),
		fx.Annotate(jobs, fx.ResultTags(`group:"jobs"`)),
	),
	personal.Provide(newPersonalData),
)

func jobs(s *Service) queue.Jobs {
	return queue.Jobs{
		Register: func(w *river.Workers) {
			river.AddWorker(w, &measureWorker{svc: s})
			river.AddWorker(w, &tidyWorker{svc: s})
		},
		Periodic: []*river.PeriodicJob{queue.Hourly(TidyArgs{})},
	}
}
