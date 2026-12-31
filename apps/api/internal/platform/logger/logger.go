// Package logger builds the root *slog.Logger: JSON in production, for the log
// pipeline, and text in development.
package logger

import (
	"bytes"
	"io"
	"log/slog"
	"os"
	"regexp"
	"strings"

	"github.com/apudiu/quranprism/api/internal/platform/config"
)

// New is the fx constructor. Components add their name with With.
func New(cfg *config.Config) *slog.Logger { return newTo(os.Stdout, cfg.App.IsProduction()) }

func newTo(w io.Writer, production bool) *slog.Logger {
	w = masked{w}
	opts := &slog.HandlerOptions{Level: slog.LevelDebug, ReplaceAttr: scrub}
	if production {
		opts.Level = slog.LevelInfo
		return slog.New(slog.NewJSONHandler(w, opts))
	}
	return slog.New(slog.NewTextHandler(w, opts))
}

// emailAddress is one inside any text; an "@" may be written as in a URL. The end has to look
// like a domain, or the paths of a stack trace ("huma/v2@v2.41.0/huma.go") would be masked.
var emailAddress = regexp.MustCompile(`[^\s"<>()\[\]{},:;=\\@]+(@|%40)([\p{L}\p{N}_-]+\.)+\p{L}`)

// masked hides the names in email addresses (PRV-10), and leaves the domain, which says whose
// server refused a mail. It works on the finished line: addresses also come inside the errors
// of libraries. A handler writes each line in one piece.
type masked struct{ w io.Writer }

func (m masked) Write(line []byte) (int, error) {
	if _, err := m.w.Write(maskAddresses(line)); err != nil {
		return 0, err
	}
	return len(line), nil
}

func maskAddresses(line []byte) []byte {
	return emailAddress.ReplaceAllFunc(line, func(found []byte) []byte {
		at := bytes.LastIndexByte(found, '@')
		if at < 0 {
			at = bytes.LastIndex(found, []byte("%40"))
		}
		return append([]byte("***"), found[at:]...)
	})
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
