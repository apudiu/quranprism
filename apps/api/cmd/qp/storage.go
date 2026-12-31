package main

import (
	"context"
	"time"

	"github.com/caarlos0/env/v11"
	"github.com/spf13/cobra"

	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// storage:setup makes the buckets of a development stack. In production they belong to
// the infrastructure.
func newStorageSetupCmd() *cobra.Command {
	return &cobra.Command{
		Use:   "storage:setup",
		Short: "Make the buckets, rights and CORS of a development stack; safe to repeat",
		RunE: func(cmd *cobra.Command, _ []string) error {
			var cfg config.S3Config
			// Not config.Load, which asks for settings that this does not need.
			if err := env.Parse(&cfg); err != nil {
				return err
			}
			ctx, cancel := context.WithTimeout(cmd.Context(), time.Minute)
			defer cancel()
			return storage.Setup(ctx, cfg)
		},
	}
}
