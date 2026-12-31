package notify

import (
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Module wires the notify package into the fx graph.
var Module = fx.Module("notify",
	fx.Provide(
		NewService,
		NewHandler,
		fx.Annotate(
			func(h *Handler) router.Registrar { return h },
			fx.ResultTags(`group:"routes"`),
		),
		fx.Annotate(newJobs, fx.ResultTags(`group:"jobs"`)),
	),
	personal.Provide(newPersonalData),
	personal.ProvideOld(old),
)
