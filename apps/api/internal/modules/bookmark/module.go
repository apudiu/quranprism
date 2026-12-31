// Package bookmark holds the bookmarks that people put on Ayahs, with notes and categories
// (docs/prd/bookmarks.md). They are private and nobody can share them (BM-1): no operation
// takes the id of another person, and every query is bound to the owner.
package bookmark

import (
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Module wires the bookmark package into the fx graph.
var Module = fx.Module("bookmark",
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
