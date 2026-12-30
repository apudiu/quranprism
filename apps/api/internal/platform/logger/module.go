package logger

import (
	"log/slog"

	"go.uber.org/fx"
	"go.uber.org/fx/fxevent"
)

// Module provides the application's root *slog.Logger.
var Module = fx.Module("logger",
	fx.Provide(New),
)

// FxEvents sends fx's own messages to our logger, so that a production log is JSON on
// every line. It belongs to the application and not into Module, where fx would apply
// it to that module alone.
var FxEvents = fx.WithLogger(func(log *slog.Logger) fxevent.Logger {
	l := &fxevent.SlogLogger{Logger: log.With("subsystem", "fx")}
	l.UseLogLevel(slog.LevelDebug)
	return l
})
