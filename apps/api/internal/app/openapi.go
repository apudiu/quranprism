package app

import (
	"encoding/json"
	"fmt"
	"log/slog"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"go.uber.org/fx"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/jwt"
	"github.com/apudiu/quranprism/api/internal/platform/mailer"
	"github.com/apudiu/quranprism/api/internal/platform/media"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// OpenAPI builds the document that describes the API, from which the TypeScript
// client is generated. It composes the real modules on a platform of nothing: no
// environment, no database. That works as long as constructors only keep what they
// are given, which openapi_test.go holds them to.
func OpenAPI() ([]byte, error) {
	var api huma.API
	app := fx.New(
		fx.NopLogger,
		fx.Supply(&config.Config{}, slog.New(slog.DiscardHandler)),
		fx.Provide(func() (*pgxpool.Pool, *sqlcdb.Queries, *redis.Client, *jwt.Service, mailer.Mailer, *queue.Client, *storage.Store, *media.Meter) {
			return nil, nil, nil, nil, nil, nil, nil, nil
		}),
		Domains,
		fx.Invoke(func(in routerIn) { api = newAPI(chi.NewRouter(), in) }),
	)
	if err := app.Err(); err != nil {
		return nil, fmt.Errorf("openapi: compose: %w", err)
	}
	doc, err := json.MarshalIndent(api.OpenAPI(), "", "  ")
	if err != nil {
		return nil, fmt.Errorf("openapi: marshal: %w", err)
	}
	return append(doc, '\n'), nil
}
