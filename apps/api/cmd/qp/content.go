package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/spf13/cobra"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/content"
)

// content:ingest puts the Arabic text, which is part of this program, into the database. It
// belongs to every deployment, after the migrations. When what is stored differs from the
// pinned text, it changes nothing and fails, so that the deployment stops.
func newContentIngestCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "content:ingest",
		Short: "Put the pinned Arabic text into the database; safe to repeat",
		RunE: func(*cobra.Command, []string) error {
			dsn, err := databaseURL()
			if err != nil {
				return err
			}
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
			defer cancel()
			pool, err := pgxpool.New(ctx, dsn)
			if err != nil {
				return fmt.Errorf("pool: %w", err)
			}
			defer pool.Close()
			done, err := content.Ingest(ctx, pool)
			// Also when that refused: then the API has to stop serving the text now, and not
			// after the check of the next day. And when it repaired something, to serve it again.
			q := sqlcdb.New(pool)
			log := slog.New(slog.NewTextHandler(os.Stderr, nil))
			checked := content.NewService(q, pool, audit.NewService(q), log).Check(ctx)
			if err := errors.Join(err, checked); err != nil {
				return err
			}
			fmt.Printf("content: added %d Surahs, %d Ayahs; wrote %d names and meanings, %d sajdah notes\n",
				done.Surahs, done.Ayahs, done.Names, done.SajdahNotes)
			return nil
		},
	}
}
