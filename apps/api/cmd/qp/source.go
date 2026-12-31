package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/caarlos0/env/v11"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/spf13/cobra"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/queue"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// source:purge deletes the texts and recordings of a Source that declined or whose terms
// ended (SRC-19). Without --confirm it only says what would go. The files are deleted by a
// job, so a worker has to run.
func newSourcePurgeCmd() *cobra.Command {
	var slug, confirm string
	cmd := &cobra.Command{
		Use:   "source:purge",
		Short: "Show what a purge of a Source would delete, and with --confirm=SLUG delete it for good",
		RunE: func(cmd *cobra.Command, _ []string) error {
			return runSourcePurge(cmd.Context(), slug, confirm)
		},
	}
	cmd.Flags().StringVar(&slug, "source", "", "Slug of the Source")
	cmd.Flags().StringVar(&confirm, "confirm", "", "The same slug once more, to do it")
	_ = cmd.MarkFlagRequired("source")
	return cmd
}

func runSourcePurge(ctx context.Context, slug, confirm string) error {
	dsn, err := databaseURL()
	if err != nil {
		return err
	}
	// Not config.Load, which asks for settings that this does not need.
	var s3 config.S3Config
	if err := env.Parse(&s3); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return fmt.Errorf("pool: %w", err)
	}
	defer pool.Close()
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelWarn}))
	files, err := storage.New(&config.Config{S3: s3}, storage.Requests)
	if err != nil {
		return err
	}
	jobs, err := queue.NewInsertOnly(pool, log)
	if err != nil {
		return err
	}
	q := sqlcdb.New(pool)
	svc := catalog.NewService(q, pool, audit.NewService(q), files, jobs, catalog.NoPlaylists{}, log)

	source, err := q.GetSourceBySlug(ctx, slug)
	if err != nil {
		return fmt.Errorf("source %q: %w", slug, err)
	}
	would, err := svc.ShowPurge(ctx, source.ID)
	if err != nil {
		return err
	}
	fmt.Printf("%s (%s), %s: %s\n", would.Source.Slug, would.Source.Name, would.Source.State, would.Source.Reason)
	for _, t := range would.Tables {
		fmt.Printf("  %-20s %d %s\n", t.Table, t.Rows, t.Effect)
	}
	fmt.Printf("  %-20s %d deleted, %d bytes\n", "files", would.Files, would.Bytes)
	if confirm == "" {
		fmt.Printf("nothing was done. To delete this for good: --confirm=%s\n", slug)
		return nil
	}
	if confirm != slug {
		return errors.New("--confirm is not the slug of the Source; nothing was done")
	}
	if _, err := svc.PurgeSource(ctx, audit.Actor{Kind: audit.KindCLI}, source.ID, confirm); err != nil {
		return err
	}
	fmt.Println("purged. The worker deletes the files.")
	return nil
}
