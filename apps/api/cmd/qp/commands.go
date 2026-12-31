package main

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/caarlos0/env/v11"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/spf13/cobra"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/platform/config"
)

// modeCheck says what a command wants to know about CATALOG_MODE before it does anything.
type modeCheck int

const (
	undecided modeCheck = iota // refused: whoever adds a command has to think about it
	// The database has to be of this mode. For everything that writes to it.
	sameMode
	// The same, but a database that does not say yet is taken too.
	sameModeOrNew
	// The fx graph checks before anything else starts (catalog.Module).
	atItsStart
	// It only reads, needs no database, or empties one to begin anew.
	noCheck
)

type command struct {
	*cobra.Command
	mode modeCheck
}

// commands is the list of all of them. There is no other way for one to get into qp.
func commands() []command {
	return []command{
		{newServeAPICmd(), atItsStart},
		{newServeWorkerCmd(), atItsStart},
		{newServeCronCmd(), atItsStart},
		{newMigrateUpCmd(), sameModeOrNew},
		{newMigrateDownCmd(), sameModeOrNew},
		{newMigrateStatusCmd(), noCheck},
		{newMigrateFreshCmd(), noCheck}, // development only, and how a database gets another mode
		{newMigrateQueueCmd(), sameModeOrNew},
		{newSeedRunCmd(), sameMode},
		{newContentIngestCmd(), sameMode},
		{newStorageSetupCmd(), noCheck},
		{newSourcePurgeCmd(), sameMode},
		{newCheckCatalogCmd(), sameMode},
		{newAdminGrantCmd(), sameMode},
		{newUserExportCmd(), sameMode},
		{newUserEraseCmd(), sameMode},
		{newOpenAPICmd(), noCheck},
	}
}

func newRoot(all []command) *cobra.Command {
	root := &cobra.Command{
		Use:   "qp",
		Short: "quranprism api control plane",
		// SilenceErrors stays on so main() can prefix the error with
		// "qp:" instead of cobra's bare "Error:". SilenceUsage stays
		// off so flag-validation failures include the usage block —
		// the help hint is more valuable than the noise it adds on
		// runtime errors.
		SilenceErrors: true,
	}
	for _, c := range all {
		c.PreRunE = func(cmd *cobra.Command, _ []string) error { return c.mode.check(cmd.Context()) }
		root.AddCommand(c.Command)
	}
	return root
}

func (m modeCheck) check(ctx context.Context) error {
	switch m {
	case undecided:
		return errors.New("this command does not say how it looks at CATALOG_MODE: see commands.go")
	case noCheck, atItsStart:
		return nil
	case sameMode, sameModeOrNew:
	}
	mode, err := catalogMode()
	if err != nil {
		return err
	}
	dsn, err := databaseURL()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return fmt.Errorf("pool: %w", err)
	}
	defer pool.Close()
	return catalog.CheckInstallation(ctx, sqlcdb.New(pool), mode, m == sameModeOrNew)
}

// catalogMode is the setting alone: config.Load asks for more than most commands need.
func catalogMode() (config.CatalogConfig, error) {
	var cfg config.CatalogConfig
	if err := env.Parse(&cfg); err != nil {
		return cfg, err
	}
	return cfg, cfg.Check()
}
