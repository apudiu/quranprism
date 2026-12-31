package middleware

import (
	"bytes"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

// StorableText refuses what is no UTF-8, and the character U+0000, in every text of a request:
// PostgreSQL stores neither, and each query would fail on its own. Bodies that are not JSON,
// such as files, pass.
func StorableText(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !storable(r.URL.Path) {
				refuse(w, r, log, unstorable("path"))
				return
			}
			for key, values := range r.URL.Query() {
				if !storable(key) || !storable(strings.Join(values, " ")) {
					refuse(w, r, log, unstorable("query"))
					return
				}
			}
			if ct := r.Header.Get("Content-Type"); r.Body != nil && (ct == "" || strings.Contains(ct, "json")) {
				r.Body = &storableJSON{ReadCloser: r.Body}
			}
			next.ServeHTTP(w, r)
		})
	}
}

func storable(s string) bool { return utf8.ValidString(s) && !strings.Contains(s, "\x00") }

func unstorable(where string) error {
	return &httperr.E{
		Status: http.StatusUnprocessableEntity, Code: "invalid_text",
		Message: "a text holds a character that cannot be stored", Field: where,
	}
}

// storableJSON reads JSON and fails at the first byte that cannot be stored. It looks at the
// bytes as they pass, so that the limits on size and time of whoever reads stay in force.
type storableJSON struct {
	io.ReadCloser
	matched int    // how much of \u0000 the last bytes are
	cut     []byte // the beginning of a character whose end has not come yet
}

func (j *storableJSON) Read(p []byte) (int, error) {
	got, err := j.ReadCloser.Read(p)
	for _, b := range p[:got] {
		switch {
		case b == 0:
			return 0, unstorable("body")
		case b == '\\' && j.matched != 1: // the second of two is an escaped one
			j.matched = 1
		case j.matched == 1 && b == 'u', j.matched > 1 && b == '0':
			j.matched++
		default:
			j.matched = 0
		}
		if j.matched == len(`\u0000`) {
			return 0, unstorable("body")
		}
	}
	rest := append(j.cut, p[:got]...)
	for !utf8.Valid(rest) {
		at := bytes.IndexFunc(rest, func(r rune) bool { return r == utf8.RuneError })
		if _, size := utf8.DecodeRune(rest[at:]); size > 1 { // U+FFFD itself, which somebody wrote
			rest = rest[at+size:]
			continue
		}
		if utf8.FullRune(rest[at:]) || errors.Is(err, io.EOF) {
			return 0, unstorable("body")
		}
		j.cut = bytes.Clone(rest[at:])
		return got, err
	}
	j.cut = nil
	return got, err
}
