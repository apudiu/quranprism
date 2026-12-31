package middleware

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
)

func TestPlacesForUploads(t *testing.T) {
	places, inside, leave := places(make(chan struct{}, 2), time.Minute, slog.New(slog.DiscardHandler)), make(chan bool), make(chan bool)
	h := places(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		inside <- true
		if <-leave; r.URL.Path == "/panic" {
			panic("in a handler")
		}
	}))
	call := func(path string) *httptest.ResponseRecorder {
		defer func() { _ = recover() }()
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(http.MethodPost, path, nil))
		return w
	}
	for range 3 { // a place comes back, also after a panic
		done := make(chan bool)
		for _, path := range []string{"/", "/panic"} {
			go func() { call(path); done <- true }()
			<-inside
		}
		w := call("/")
		if w.Code != 503 || w.Header().Get("Retry-After") != "10" || !strings.Contains(w.Body.String(), `"uploads_busy"`) {
			t.Errorf("the third: %d, %v, %s", w.Code, w.Header(), w.Body)
		}
		for range 2 {
			leave <- true
		}
		<-done
		<-done
	}
}

// A sender that stops sending gives its place back.
func TestAnUploadHasAnEnd(t *testing.T) {
	read := make(chan error, 1)
	server := httptest.NewServer(places(make(chan struct{}, 1), 200*time.Millisecond, slog.New(slog.DiscardHandler))(
		http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			b := make([]byte, 10)
			_, _ = r.Body.Read(b)
			_, err := r.Body.Read(b)
			read <- err
		})))
	defer server.Close()
	body := &slow{until: make(chan struct{})}
	defer close(body.until)
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, server.URL, body)
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		if res, err := http.DefaultClient.Do(req); err == nil {
			_ = res.Body.Close()
		}
	}()
	select {
	case err := <-read:
		if err == nil {
			t.Error("no error")
		}
	case <-time.After(10 * time.Second):
		t.Error("it waits for good")
	}
}

type slow struct {
	until chan struct{}
	begun bool
}

func (s *slow) Read(p []byte) (int, error) {
	if s.begun {
		<-s.until
		return 0, http.ErrBodyReadAfterClose
	}
	s.begun = true
	return copy(p, "x"), nil
}

// Who may not upload takes no place, and learns nothing about how busy we are.
func TestAStrangerTakesNoPlace(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	g := NewGuard(nil, nil, nil, nil, log)
	for range uploadsAtOnce {
		g.uploads <- struct{}{}
	}
	r := chi.NewRouter()
	op := g.Uploads(g.SignedIn(huma.Operation{OperationID: "upload", Method: http.MethodPost, Path: "/upload"}))
	huma.Register(humachi.New(r, huma.DefaultConfig("test", "1")), op, func(context.Context, *struct{}) (*struct{}, error) { return nil, nil })
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/upload", nil))
	if w.Code != http.StatusUnauthorized {
		t.Errorf("%d: %s", w.Code, w.Body)
	}
}
