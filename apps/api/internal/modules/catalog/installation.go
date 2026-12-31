package catalog

import (
	"context"
	"fmt"

	"go.uber.org/fx"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// Install writes into a new database which catalog it is for. In one that says so already it
// only compares: it is written once.
func Install(ctx context.Context, q *sqlcdb.Queries, cfg config.CatalogConfig) error {
	if err := cfg.Check(); err != nil {
		return err
	}
	if err := q.SetInstallation(ctx, cfg.Mode); err != nil {
		return fmt.Errorf("catalog: installation: %w", err)
	}
	return checkInstallation(ctx, q, cfg.Mode)
}

func checkInstallation(ctx context.Context, q *sqlcdb.Queries, mode string) error {
	row, err := q.GetInstallation(ctx)
	if db.IsNoRows(err) {
		return fmt.Errorf("catalog: the database does not say which catalog it is for: run `qp migrate:up`")
	}
	if err != nil {
		return fmt.Errorf("catalog: installation: %w", err)
	}
	if row.Mode != mode {
		return fmt.Errorf("catalog: CATALOG_MODE is %q, and this database is of a %q installation", mode, row.Mode)
	}
	return nil
}

// refuseOtherMode stops a program at its start whose setting is not that of the database: a
// public one on the data of a demo, or the other way round (SRC-16).
func refuseOtherMode(lc fx.Lifecycle, q *sqlcdb.Queries, cfg *config.Config) {
	lc.Append(fx.Hook{OnStart: func(ctx context.Context) error {
		return checkInstallation(ctx, q, cfg.Catalog.Mode)
	}})
}
