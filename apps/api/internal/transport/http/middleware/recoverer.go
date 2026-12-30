package middleware

import (
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"

	chimiddleware "github.com/go-chi/chi/v5/middleware"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// Recoverer answers a panic like any other failure of ours: a problem body, and a
// log line that its request id leads to.
func Recoverer(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ww := chimiddleware.NewWrapResponseWriter(w, r.ProtoMajor)
			defer func() {
				p := recover()
				if p == nil {
					return
				}
				if p == http.ErrAbortHandler {
					panic(p) // a handler that asks net/http to drop the connection
				}
				log.Error("request panicked", "path", r.URL.Path, "panic", fmt.Sprint(p), "stack", string(debug.Stack()))
				if ww.Status() != 0 {
					// Half an answer is on its way. Ending it in good order would make
					// it look whole, so the connection is broken instead.
					panic(http.ErrAbortHandler)
				}
				httperr.Write(ww, r, log, chimiddleware.GetReqID(r.Context()), fmt.Errorf("panic: %v", p))
			}()
			next.ServeHTTP(ww, r)
		})
	}
}
