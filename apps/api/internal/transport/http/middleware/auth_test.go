package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

type accounts struct{ err error }

func (a accounts) CheckAccount(context.Context, uuid.UUID) error { return a.err }

func TestVerifiedRequired(t *testing.T) {
	id := uuid.NewString()
	for name, tc := range map[string]struct {
		id   string
		err  error
		want int
	}{
		"a good account":       {id, nil, 200},
		"one that is refused":  {id, httperr.New(403, "account_disabled", "x"), 403},
		"the database is away": {id, errors.New("away"), 500},
		"an id that is none":   {"x", nil, 401},
	} {
		w := httptest.NewRecorder()
		VerifiedRequired(accounts{tc.err}, nopLogger())(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(200)
		})).ServeHTTP(w, withIdentity(httptest.NewRequest("GET", "/", nil), tc.id))
		if w.Code != tc.want {
			t.Errorf("%s: %d, want %d", name, w.Code, tc.want)
		}
	}
}
