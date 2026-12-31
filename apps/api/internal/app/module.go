package app

import (
	"go.uber.org/fx"

	aclmod "github.com/apudiu/quranprism/api/internal/modules/acl"
	auditmod "github.com/apudiu/quranprism/api/internal/modules/audit"
	authmod "github.com/apudiu/quranprism/api/internal/modules/auth"
	bookmarkmod "github.com/apudiu/quranprism/api/internal/modules/bookmark"
	catalogmod "github.com/apudiu/quranprism/api/internal/modules/catalog"
	contentmod "github.com/apudiu/quranprism/api/internal/modules/content"
	notifymod "github.com/apudiu/quranprism/api/internal/modules/notify"
	privacymod "github.com/apudiu/quranprism/api/internal/modules/privacy"
	recitationmod "github.com/apudiu/quranprism/api/internal/modules/recitation"
	usermod "github.com/apudiu/quranprism/api/internal/modules/user"
	"github.com/apudiu/quranprism/api/internal/personal"
	"github.com/apudiu/quranprism/api/internal/platform/cache"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/platform/logger"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/pubsub"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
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
	media.Module,
)

// Domains is the registry of business modules currently in the api.
// Adding a new module = one line here; nothing else.
var Domains = fx.Options(
	catalogmod.Module, // first: at the start it refuses a database of another CATALOG_MODE, before anybody writes
	aclmod.Module,
	auditmod.Module,
	usermod.Module,
	authmod.Module,
	contentmod.Module,
	recitationmod.Module,
	bookmarkmod.Module,
	notifymod.Module,
	privacymod.Module,
	personal.Module,
	fx.Provide(httpmw.NewGuard, mailer.NewOutbox),
)

// API is what serve:api runs on the platform, but for the listener. The tests run the same.
var API = fx.Options(
	storage.Module(storage.Requests),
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

// Jobs is what does jobs, with the keys for it. The tests run the same.
var Jobs = fx.Options(
	storage.Module(storage.Jobs),
	Domains,
)

// Tool builds what a command needs out of the parts of the API, so that both get the same, but
// starts nothing. It ends with the command.
func Tool(options ...fx.Option) error {
	return fx.New(Platform, storage.Module(storage.Requests), Domains, fx.Options(options...), fx.NopLogger).Err()
}

// WorkerApp is the graph behind `qp serve:worker`, which does the jobs of the queue.
var WorkerApp = fx.Options(
	Platform,
	Jobs,
	fx.Invoke(media.CheckOnStart), // before it takes a job
	queue.Worker,
)

// CronApp is the graph behind `qp serve:cron`, which is always there to queue the periodic
// jobs. One instance is enough; a second one does no harm.
var CronApp = fx.Options(
	Platform,
	storage.Module(storage.Requests), // it does no job
	Domains,
	queue.Cron,
)
