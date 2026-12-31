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
		fx.Annotate(jobs, fx.ParamTags(``, `group:"offer_listeners"`), fx.ResultTags(`group:"jobs"`)),
		newLookout,
	),
	personal.Provide(newPersonalData),
)

func jobs(s *Service, listeners []OfferListener) queue.Jobs {
	return queue.Jobs{
		Register: func(w *river.Workers) {
			river.AddWorker(w, &measureWorker{svc: s})
			river.AddWorker(w, &tidyWorker{svc: s})
			river.AddWorker(w, &offersWorker{svc: s, listeners: listeners})
			river.AddWorker(w, &offersCheckWorker{svc: s})
		},
		Periodic: []*river.PeriodicJob{queue.Hourly(TidyArgs{}), queue.EachFewMinutes(OffersArgs{}), queue.Daily(4, OffersCheckArgs{})},
	}
}

// ListensToOffers puts an OfferListener into the group that is told what stopped being offered.
func ListensToOffers(constructor any) fx.Option {
	return fx.Provide(fx.Annotate(constructor, fx.As(new(OfferListener)), fx.ResultTags(`group:"offer_listeners"`)))
}
