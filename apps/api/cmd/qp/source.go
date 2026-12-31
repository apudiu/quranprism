package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/spf13/cobra"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/app"
	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/modules/catalog"
)

// source:purge deletes the texts and recordings of a Source that declined or whose terms
// ended (SRC-19). Without --confirm it only says what would go. The files are deleted by a
// job, so a worker has to run. What the catalog needs comes from the parts of the API, so
// that whoever is told there about a change is told here too.
func newSourcePurgeCmd(options ...fx.Option) *cobra.Command {
	var slug, confirm string
	cmd := &cobra.Command{
		Use:   "source:purge",
		Short: "Show what a purge of a Source would delete, and with --confirm=SLUG delete it for good",
		RunE: func(cmd *cobra.Command, _ []string) error {
			var svc *catalog.Service
			var q *sqlcdb.Queries
			if err := app.Tool(append(options, fx.Populate(&svc, &q))...); err != nil {
				return err
			}
			ctx, cancel := context.WithTimeout(cmd.Context(), 10*time.Minute)
			defer cancel()
			source, err := q.GetSourceBySlug(ctx, slug)
			if err != nil {
				return fmt.Errorf("source %q: %w", slug, err)
			}
			return purgeSource(ctx, cmd.OutOrStdout(), svc, source, confirm)
		},
	}
	cmd.Flags().StringVar(&slug, "source", "", "Slug of the Source")
	cmd.Flags().StringVar(&confirm, "confirm", "", "The same slug once more, to do it")
	_ = cmd.MarkFlagRequired("source")
	return cmd
}

func purgeSource(ctx context.Context, out io.Writer, svc *catalog.Service, source sqlcdb.Source, confirm string) error {
	if source.PurgedAt.Valid {
		_, _ = fmt.Fprintf(out, "%s was purged, and all of its files were gone on %s\n", source.Slug, source.PurgedAt.Time.UTC().Format(time.RFC1123))
		return nil
	}
	would, err := svc.ShowPurge(ctx, source.ID)
	if err != nil {
		return err
	}
	text := fmt.Sprintf("%s (%s), %s: %s\n", source.Slug, source.Name, source.State, source.Reason)
	for _, t := range would.Tables {
		text += fmt.Sprintf("  %-20s %d %s\n", t.Table, t.Rows, t.Effect)
	}
	text += fmt.Sprintf("  %-20s %d deleted, %d bytes\n", "files", would.Files, would.Bytes)
	if source.PurgeAskedAt.Valid {
		text += fmt.Sprintf("this purge was asked for on %s, and is not finished\n", source.PurgeAskedAt.Time.UTC().Format(time.RFC1123))
	}
	if _, err := io.WriteString(out, text); err != nil {
		return err
	}
	if confirm == "" {
		_, err := fmt.Fprintf(out, "nothing was done. To delete this for good: --confirm=%s\n", source.Slug)
		return err
	}
	if confirm != source.Slug {
		return errors.New("--confirm is not the slug of the Source; nothing was done")
	}
	if _, err := svc.PurgeSource(ctx, audit.Actor{Kind: audit.KindCLI}, source.ID, confirm); err != nil {
		return err
	}
	_, err = fmt.Fprintln(out, "the purge has begun. A worker deletes the files: ask again without --confirm to see whether it is finished.")
	return err
}
