package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
	"github.com/apudiu/quranprism/api/internal/transport/http/router"
)

type fakeModule struct{ err error }

func (m fakeModule) Register(api huma.API) {
	type input struct {
		Body struct {
			Password string `json:"password" minLength:"12"`
		}
	}
	huma.Register(api, huma.Operation{OperationID: "fake", Method: http.MethodPost, Path: "/fake"},
		func(context.Context, *input) (*struct{}, error) {
			if m.err == nil {
				panic("boom")
			}
			return nil, m.err
		})
}

// call sends a body to a server with one operation that fails with err, or panics
// without one.
func call(t *testing.T, err error, method, path, body string) (*httptest.ResponseRecorder, httperr.Problem, string) {
	t.Helper()
	var logs bytes.Buffer
	h := NewRouter(routerIn{
		Cfg:        &config.Config{App: config.AppConfig{BaseURL: "https://app.test"}},
		Log:        slog.New(slog.NewTextHandler(&logs, nil)),
		Registrars: []router.Registrar{fakeModule{err}},
	})
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	var p httperr.Problem
	if e := json.Unmarshal(w.Body.Bytes(), &p); e != nil {
		t.Fatalf("%q is no problem: %v", w.Body, e)
	}
	return w, p, logs.String()
}

func TestEveryFailureIsAProblem(t *testing.T) {
	const good = `{"password":"long-enough-1"}`
	for name, tc := range map[string]struct {
		err                error
		method, path, body string
		status             int
		code               string
		logged             bool
	}{
		"a domain error":      {httperr.New(409, "email_taken", "taken"), "POST", "/fake", good, 409, "email_taken", false},
		"a wrapped one":       {errors.Join(errors.New("x"), httperr.Unauthorized()), "POST", "/fake", good, 401, "unauthorized", false},
		"anything else":       {errors.New("relation secret_table"), "POST", "/fake", good, 500, "internal", true},
		"a panic":             {nil, "POST", "/fake", good, 500, "internal", true},
		"too slow":            {context.DeadlineExceeded, "POST", "/fake", good, 503, "service_unavailable", true},
		"the caller left":     {context.Canceled, "POST", "/fake", good, 499, "request_cancelled", false},
		"a bad value":         {nil, "POST", "/fake", `{"password":"hunter2"}`, 422, "validation_failed", false},
		"no JSON":             {nil, "POST", "/fake", `{"password":"hunter2`, 400, "bad_request", false},
		"an unknown address":  {nil, "GET", "/nothing", "", 404, "not_found", false},
		"an unknown method":   {nil, "GET", "/fake", "", 405, "method_not_allowed", false},
		"an unexpected field": {nil, "POST", "/fake", `{"password":"long-enough-1","admin":true}`, 422, "validation_failed", false},
	} {
		t.Run(name, func(t *testing.T) {
			w, p, logs := call(t, tc.err, tc.method, tc.path, tc.body)
			if w.Code != tc.status || p.Status != tc.status || p.Code != tc.code {
				t.Errorf("got %d %+v, want %d %s", w.Code, p, tc.status, tc.code)
			}
			if ct := w.Header().Get("Content-Type"); ct != "application/problem+json" {
				t.Errorf("content type %q", ct)
			}
			for _, secret := range []string{"hunter2", "secret_table", "boom"} {
				if strings.Contains(w.Body.String(), secret) {
					t.Errorf("the answer tells %q: %s", secret, w.Body)
				}
			}
			if logged := strings.Contains(logs, "request failed"); logged != tc.logged {
				t.Errorf("cause logged: %v, want %v\n%s", logged, tc.logged, logs)
			}
			if (p.RequestID != "") != (tc.status >= 500) {
				t.Errorf("request id %q with status %d", p.RequestID, tc.status)
			}
		})
	}
}

// What is worth trying again says when, to the second and never "at once".
func TestRetryAfter(t *testing.T) {
	const body = `{"password":"long-enough-1"}`
	for want, err := range map[string]error{
		"90": httperr.TooManyRequests("rate_limited", "x", 89500*time.Millisecond),
		"1":  httperr.TooManyRequests("rate_limited", "x", 0),
		"5":  context.DeadlineExceeded,
		"":   httperr.Unauthorized(),
	} {
		if w, _, _ := call(t, err, "POST", "/fake", body); w.Header().Get("Retry-After") != want {
			t.Errorf("%v: %q, want %q", err, w.Header().Get("Retry-After"), want)
		}
	}
}

func TestCORSAllowsOnlyOurApps(t *testing.T) {
	h := NewRouter(routerIn{
		Cfg: &config.Config{
			App:  config.AppConfig{BaseURL: "https://app.test"},
			HTTP: config.HTTPConfig{CORSOrigins: []string{"https://admin.test"}},
		},
		Log: slog.New(slog.DiscardHandler),
	})
	for origin, want := range map[string]string{
		"https://app.test": "https://app.test", "https://admin.test": "https://admin.test", "https://evil.test": "", "": "",
	} {
		r := httptest.NewRequest(http.MethodOptions, "/v1/me", nil)
		r.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if got := w.Header().Get("Access-Control-Allow-Origin"); got != want || w.Code != http.StatusNoContent {
			t.Errorf("%q: %d, allowed %q, want %q", origin, w.Code, got, want)
		}
		if got := w.Header().Get("Access-Control-Expose-Headers"); (got == "Retry-After") != (want != "") {
			t.Errorf("%q: may read %q", origin, got)
		}
	}
}

// Any page may read what is public, but without credentials, and the answer names nothing
// that a cache would have to tell apart.
func TestCORSOfPublicPaths(t *testing.T) {
	h := NewRouter(routerIn{Cfg: &config.Config{App: config.AppConfig{BaseURL: "https://app.test"}}, Log: slog.New(slog.DiscardHandler)})
	for path, public := range map[string]bool{
		"/v1/surahs": true, "/v1/surahs/2/ayahs": true, "/v1/juz": true,
		"/v1/surahs-of-somebody": false, "/v1/me": false, "/v1/admin/surahs": false,
	} {
		for _, origin := range []string{"https://app.test", "https://anybody.test"} {
			r := httptest.NewRequest(http.MethodGet, path, nil)
			r.Header.Set("Origin", origin)
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			allowed, credentials, vary := w.Header().Get("Access-Control-Allow-Origin"), w.Header().Get("Access-Control-Allow-Credentials"), w.Header().Get("Vary")
			if got := allowed == "*" && credentials == "" && vary == ""; got != public {
				t.Errorf("%s from %s: allowed %q, credentials %q, Vary %q", path, origin, allowed, credentials, vary)
			}
		}
	}
}
