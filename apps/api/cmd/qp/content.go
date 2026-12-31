package main

import (
	"context"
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
			q := sqlcdb.New(pool)
			log := slog.New(slog.NewTextHandler(os.Stderr, nil))
			done, err := content.NewService(q, pool, audit.NewService(q), log).Ingest(ctx)
			if err != nil {
				return err
			}
			fmt.Printf("content: added %d Surahs, %d Ayahs; wrote or took away %d names and meanings, %d sajdah notes\n",
				done.Surahs, done.Ayahs, done.Words, done.SajdahNotes)
			return nil
		},
	}
}
