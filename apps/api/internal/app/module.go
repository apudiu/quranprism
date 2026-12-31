package app

import (
	"go.uber.org/fx"

	aclmod "github.com/apudiu/quranprism/api/internal/modules/acl"
	auditmod "github.com/apudiu/quranprism/api/internal/modules/audit"
	authmod "github.com/apudiu/quranprism/api/internal/modules/auth"
	contentmod "github.com/apudiu/quranprism/api/internal/modules/content"
	usermod "github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/platform/cache"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/platform/logger"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/pubsub"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	httpmw "github.com/apudiu/quranprism/api/internal/transport/http/middleware"
)

// Platform bundles every cross-cutting module the api process needs
// before any business logic loads. Worker / cron entrypoints reuse this
// same option.
var Platform = fx.Options(
	config.Module,
	logger.Module,
	logger.FxEvents,
	db.Module,
	cache.Module,
	pubsub.Module,
	queue.Module,
	mailer.Module,
	jwt.Module,
)

// Domains is the registry of business modules currently in the api.
// Adding a new module = one line here; nothing else.
var Domains = fx.Options(
	aclmod.Module,
	auditmod.Module,
	usermod.Module,
	authmod.Module,
	contentmod.Module,
	fx.Provide(httpmw.NewGuard, mailer.NewOutbox),
)

// API is what serve:api runs on the platform, but for the listener. The tests run the same.
var API = fx.Options(
	Domains,
	fx.Provide(NewRouter),
	fx.Invoke(contentmod.KeepWatch),
)

// HTTPApp is the full fx graph behind `qp serve:api`. The listener comes last.
var HTTPApp = fx.Options(
	Platform,
	API,
	fx.Invoke(NewHTTPServer),
)

// WorkerApp is the graph behind `qp serve:worker`, which does the jobs of the queue.
var WorkerApp = fx.Options(
	Platform,
	Domains,
	queue.Worker,
)

// CronApp is the graph behind `qp serve:cron`, which is always there to queue the periodic
// jobs. One instance is enough; a second one does no harm.
var CronApp = fx.Options(
	Platform,
	Domains,
	queue.Cron,
)
