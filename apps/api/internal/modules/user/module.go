package user

import (
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/personal"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Module wires the user package into the fx graph.
var Module = fx.Module("user",
	fx.Provide(
		NewService,
		NewHandler,
		fx.Annotate(
			func(h *Handler) router.Registrar { return h },
			fx.ResultTags(`group:"routes"`),
		),
		// What middleware.Guard asks about the state of an account.
		func(s *Service) httpmw.AccountChecker { return s },
	),
	personal.Provide(newPersonalData),
)
