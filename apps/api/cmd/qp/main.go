// cmd/qp is the single binary that runs every quranprism api process —
// long-running services (serve:api / serve:worker / serve:cron),
// one-shot ops (migrate:up / migrate:down / migrate:status / migrate:queue),
// the Arabic text (content:ingest), the buckets (storage:setup), purging a Source (source:purge) and admin bootstrap (admin:grant). Subcommands use colon-namespacing
// (`qp admin:grant`) so groups read at a glance and the CLI scales as
// future tasks add their own commands.
package main

import (
	"context"
	"fmt"
	"os"
)

func main() {
	if err := newRoot(commands()).ExecuteContext(context.Background()); err != nil {
		fmt.Fprintln(os.Stderr, "qp:", err)
		os.Exit(1)
	}
}
