package catalog

import (
	"context"
	"fmt"

	"go.uber.org/fx"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/db"
)

// CheckInstallation fails when CATALOG_MODE is not the mode that the database is for: a public
// program on the data of a demo, or the other way round (SRC-16). Where it mayBeNew, a
// database that does not say anything yet is taken too.
func CheckInstallation(ctx context.Context, q *sqlcdb.Queries, cfg config.CatalogConfig, mayBeNew bool) error {
	if err := cfg.Check(); err != nil {
		return err
	}
	has, err := q.HasInstallation(ctx)
	if err != nil {
		return fmt.Errorf("catalog: installation: %w", err)
	}
	var row sqlcdb.Installation
	if has {
		if row, err = q.GetInstallation(ctx); err != nil && !db.IsNoRows(err) {
			return fmt.Errorf("catalog: installation: %w", err)
		}
	}
	switch row.Mode {
	case cfg.Mode:
		return nil
	case "":
		if mayBeNew {
			return nil
		}
		return fmt.Errorf("catalog: the database does not say which catalog it is for: run `qp migrate:up`")
	default:
		return fmt.Errorf("catalog: CATALOG_MODE is %q, and this database is of a %q installation", cfg.Mode, row.Mode)
	}
}

// Install writes into a new database which catalog it is for. In one that says so already it
// only compares: it is written once.
func Install(ctx context.Context, q *sqlcdb.Queries, cfg config.CatalogConfig) error {
	if err := cfg.Check(); err != nil {
		return err
	}
	if err := q.SetInstallation(ctx, cfg.Mode); err != nil {
		return fmt.Errorf("catalog: installation: %w", err)
	}
	return CheckInstallation(ctx, q, cfg, false)
}

// refuseOtherMode stops a program at its start whose setting is not that of the database.
func refuseOtherMode(lc fx.Lifecycle, q *sqlcdb.Queries, cfg *config.Config) {
	lc.Append(fx.Hook{OnStart: func(ctx context.Context) error {
		return CheckInstallation(ctx, q, cfg.Catalog, false)
	}})
}
