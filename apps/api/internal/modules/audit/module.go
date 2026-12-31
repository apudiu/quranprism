package audit

import (
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Module wires the audit package into the fx graph.
var Module = fx.Module("audit",
	fx.Provide(
		NewService,
		NewHandler,
		fx.Annotate(
			func(h *Handler) router.Registrar { return h },
			fx.ResultTags(`group:"routes"`),
		),
	),
	personal.Provide(newPersonalData),
)
