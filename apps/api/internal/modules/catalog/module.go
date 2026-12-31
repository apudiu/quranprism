package catalog

import (
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Module wires the catalog package into the fx graph.
var Module = fx.Module("catalog",
	fx.Provide(
		NewService,
		NewHandler,
		func() Withdrawals { return NoPlaylists{} },
		fx.Annotate(
			func(h *Handler) router.Registrar { return h },
			fx.ResultTags(`group:"routes"`),
		),
		fx.Annotate(jobs, fx.ResultTags(`group:"jobs"`)),
	),
	personal.Provide(newPersonalData),
	fx.Invoke(refuseOtherMode),
)
