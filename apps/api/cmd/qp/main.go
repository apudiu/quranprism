// cmd/qp is the single binary that runs every quranprism api process —
// long-running services (serve:api / serve:worker / serve:cron),
// one-shot ops (migrate:up / migrate:down / migrate:status / migrate:queue),
// the Arabic text (content:ingest), the buckets (storage:setup), purging a Source (source:purge) and admin bootstrap (admin:grant). Subcommands use colon-namespacing
// (`qp admin:grant`) so groups read at a glance and the CLI scales as
// future tasks add their own commands.
package main

import (
	"fmt"
	"os"

	"github.com/spf13/cobra"
)

func main() {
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
	root.AddCommand(
		newServeAPICmd(),
		newServeWorkerCmd(),
		newServeCronCmd(),
		newMigrateUpCmd(),
		newMigrateDownCmd(),
		newMigrateStatusCmd(),
		newMigrateFreshCmd(),
		newMigrateQueueCmd(),
		newSeedRunCmd(),
		newContentIngestCmd(),
		newStorageSetupCmd(),
		newSourcePurgeCmd(),
		newAdminGrantCmd(),
		newOpenAPICmd(),
	)

	if err := root.Execute(); err != nil {
		fmt.Fprintln(os.Stderr, "qp:", err)
		os.Exit(1)
	}
}
