package main

import (
	"context"
	"fmt"
	"time"

	"github.com/spf13/cobra"
	"go.uber.org/fx"

	"github.com/apudiu/quranprism/api/internal/app"
	"github.com/apudiu/quranprism/api/internal/modules/recitation"
)

// check:catalog does at once what a job does each night: it looks at every published Surah
// anew, and withdraws what lacks a file, its audio check or its text.
func newCheckCatalogCmd(options ...fx.Option) *cobra.Command {
	return &cobra.Command{
		Use:   "check:catalog",
		Short: "Check all that is published, and withdraw what does not hold",
		RunE: func(cmd *cobra.Command, _ []string) error {
			var svc *recitation.Service
			if err := app.Tool(append(options, fx.Populate(&svc))...); err != nil {
				return err
			}
			ctx, cancel := context.WithTimeout(cmd.Context(), 30*time.Minute)
			defer cancel()
			fallen, err := svc.CheckOffers(ctx)
			if err != nil {
				return err
			}
			if fallen == 0 {
				_, err = fmt.Fprintln(cmd.OutOrStdout(), "all that is published holds")
				return err
			}
			return fmt.Errorf("%d published Surahs did not hold and are withdrawn: the audit log names them", fallen)
		},
	}
}
