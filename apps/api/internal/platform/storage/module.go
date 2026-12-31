package storage

import (
	"context"
	"log/slog"
	"os"

	"go.uber.org/fx"
)

// Module provides the *Store with the keys that this kind of process has, and clears away
// at the start what a killed process left on the disk.
func Module(role Role) fx.Option {
	return fx.Module("storage", fx.Supply(role), fx.Provide(New), fx.Invoke(func(lc fx.Lifecycle, log *slog.Logger) {
		lc.Append(fx.Hook{OnStart: func(context.Context) error {
			if n, err := sweep(os.TempDir()); err != nil || n > 0 {
				log.Info("files of killed processes removed", "count", n, "err", err)
			}
			return nil
		}})
	}))
}
