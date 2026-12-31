package middleware

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

const (
	uploadsAtOnce = 4               // in each process; every one holds disk, and has to be read and stored
	uploadTime    = 5 * time.Minute // 20 MB with 0.5 Mbit/s; without an end a slow sender keeps its place
	uploadsRetry  = 10 * time.Second
)

// Uploads is for every operation that takes a file. All of them share a few places; who
// finds none gets a 503 before anything of the body is read. It goes around the checks of
// who may call, which then run first, so that a stranger takes no place:
// g.Uploads(g.Permission("…", op)).
func (g *Guard) Uploads(op huma.Operation) huma.Operation {
	return g.UploadsWithin(uploadTime, op)
}

// UploadsWithin is Uploads for what is larger than a document and takes longer.
func (g *Guard) UploadsWithin(limit time.Duration, op huma.Operation) huma.Operation {
	op.BodyReadTimeout = limit
	op.Middlewares = append(op.Middlewares, inHuma(places(g.uploads, limit, g.log)))
	return op
}

func places(free chan struct{}, limit time.Duration, log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			select {
			case free <- struct{}{}:
				defer func() { <-free }()
			default:
				refuse(w, r, log, &httperr.E{
					Status: http.StatusServiceUnavailable, Code: "uploads_busy",
					Message: "other files are being uploaded right now, try again in a moment", RetryAfter: uploadsRetry,
				})
				return
			}
			_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(limit))
			next.ServeHTTP(w, r)
		})
	}
}
