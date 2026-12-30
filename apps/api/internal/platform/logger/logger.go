// Package logger builds the root *slog.Logger: JSON in production, for the log
// pipeline, and text in development.
package logger

import (
	"io"
	"log/slog"
	"os"
	"strings"

	"github.com/apudiu/quranprism/api/internal/platform/config"
)

// New is the fx constructor. Components add their name with With.
func New(cfg *config.Config) *slog.Logger { return newTo(os.Stdout, cfg.App.IsProduction()) }

func newTo(w io.Writer, production bool) *slog.Logger {
	opts := &slog.HandlerOptions{Level: slog.LevelDebug, ReplaceAttr: scrub}
	if production {
		opts.Level = slog.LevelInfo
		return slog.New(slog.NewJSONHandler(w, opts))
	}
	return slog.New(slog.NewTextHandler(w, opts))
}

// secret holds the names whose values are never logged (PRV-10). It is done here and
// not where something is logged, so that nobody has to remember it.
var secret = map[string]bool{
	"password": true, "password_confirmation": true, "current_password": true, "new_password": true,
	"token": true, "access_token": true, "refresh_token": true,
	"cookie": true, "set-cookie": true, "authorization": true,
}

func scrub(_ []string, a slog.Attr) slog.Attr {
	if secret[strings.ToLower(a.Key)] {
		return slog.String(a.Key, "[removed]")
	}
	return a
}
