package privacy

import (
	"time"

	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/modules/auth"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

// Module wires the privacy package into the fx graph.
var Module = fx.Module("privacy",
	fx.Provide(
		NewService,
		NewHandler,
		newPost,
		func() Clock { return Clock{Machine: time.Now, Ahead: func() time.Duration { return 0 }} },
		func(p post) auth.Returns { return p },
		fx.Annotate(
			func(h *Handler) router.Registrar { return h },
			fx.ResultTags(`group:"routes"`),
		),
		fx.Annotate(newJobs, fx.ResultTags(`group:"jobs"`)),
	),
	personal.Provide(newPersonalData),
	personal.ProvideOld(old),
)
