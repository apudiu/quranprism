package middleware

import (
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// NoNUL refuses the character U+0000 in every text of a request: PostgreSQL stores none, and
// each query would fail on its own. Bodies that are not JSON, such as files, pass.
func NoNUL(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.Contains(r.URL.Path, "\x00") {
				refuse(w, r, log, nulIn("path"))
				return
			}
			for key, values := range r.URL.Query() {
				if strings.Contains(key+strings.Join(values, ""), "\x00") {
					refuse(w, r, log, nulIn("query"))
					return
				}
			}
			if ct := r.Header.Get("Content-Type"); r.Body != nil && (ct == "" || strings.Contains(ct, "json")) {
				r.Body = &nulFree{ReadCloser: r.Body}
			}
			next.ServeHTTP(w, r)
		})
	}
}

func nulIn(where string) error {
	return &httperr.E{
		Status: http.StatusUnprocessableEntity, Code: "invalid_text",
		Message: "a text holds a character that cannot be stored", Field: where,
	}
}

// nulFree reads JSON and fails at the first NUL. It looks at the bytes as they pass, so that
// the limits on size and time of whoever reads stay in force.
type nulFree struct {
	io.ReadCloser
	matched int // how much of \u0000 the last bytes are
}

func (n *nulFree) Read(p []byte) (int, error) {
	got, err := n.ReadCloser.Read(p)
	for _, b := range p[:got] {
		switch {
		case b == 0:
			return 0, nulIn("body")
		case b == '\\' && n.matched != 1: // the second of two is an escaped one
			n.matched = 1
		case n.matched == 1 && b == 'u', n.matched > 1 && b == '0':
			n.matched++
		default:
			n.matched = 0
		}
		if n.matched == len(`\u0000`) {
			return 0, nulIn("body")
		}
	}
	return got, err
}
