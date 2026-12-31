package storage

import (
	"bytes"
	"context"
	"crypto/md5" //nolint:gosec // what S3 asks for
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"

	"github.com/apudiu/quranprism/api/internal/platform/config"
)

// against is a store whose server does what h says.
func against(t *testing.T, answer time.Duration, h http.HandlerFunc) *Store {
	t.Helper()
	// A handler that has not read the body does not hear that the client is gone.
	ctx, cancel := context.WithCancel(context.Background())
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { h(w, r.WithContext(ctx)) }))
	t.Cleanup(func() { cancel(); server.Close() })
	s, err := build(config.S3Config{PrivateBucket: "a", PublicBucket: "b", PublicURL: "x", Endpoint: server.URL, PathStyle: true, Region: "auto"}, "k", "s", answer)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func hang(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() }

func quickly(t *testing.T, what string, do func() error) {
	t.Helper()
	begin := time.Now()
	if err := do(); !errors.Is(err, ErrUnreachable) {
		t.Errorf("%s: %v", what, err)
	}
	if d := time.Since(begin); d > 15*time.Second {
		t.Errorf("%s: it took %s", what, d)
	}
}

func TestAStoreThatHangs(t *testing.T) {
	// It takes the request and never answers.
	s := against(t, 200*time.Millisecond, hang)
	quickly(t, "no answer", func() error { _, _, err := s.Get(t.Context(), Private, "k"); return err })

	// It does not even take it: only the end of the whole exchange helps.
	s = against(t, time.Hour, hang)
	s.time = func(int64) time.Duration { return 300 * time.Millisecond }
	f, err := Receive(bytes.NewReader(make([]byte, 20<<20)), 20<<20)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = f.Close() }()
	quickly(t, "put", func() error { return s.Put(t.Context(), Private, "k", f, PutOptions{}) })
	quickly(t, "head", func() error { _, err := s.Head(t.Context(), Private, "k"); return err })
	quickly(t, "delete", func() error { return s.Delete(t.Context(), Private, "k") })
	quickly(t, "list", func() error {
		for _, err := range s.List(t.Context(), Private, "") {
			return err
		}
		return nil
	})

	// It stops in the middle of a file.
	begun := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "100")
		_, _ = w.Write([]byte("0123456789"))
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}
	s = against(t, time.Hour, begun)
	s.idle = 200 * time.Millisecond
	quickly(t, "fetch", func() error { _, err := s.Fetch(t.Context(), Private, "k", 100); return err })
	gone, cancel := context.WithCancel(t.Context())
	s.idle = time.Hour
	time.AfterFunc(200*time.Millisecond, cancel)
	if _, err := s.Fetch(gone, Private, "k", 100); !errors.Is(err, context.Canceled) || errors.Is(err, ErrUnreachable) {
		t.Errorf("the caller gave up: %v", err)
	}

	// Slow is not dead.
	s = against(t, time.Hour, func(w http.ResponseWriter, _ *http.Request) {
		for range 10 {
			_, _ = w.Write([]byte("x"))
			w.(http.Flusher).Flush()
			time.Sleep(100 * time.Millisecond)
		}
	})
	s.idle = 600 * time.Millisecond
	if f, err := s.Fetch(t.Context(), Private, "k", 100); err != nil || f.Size != 10 {
		t.Errorf("slow: %v", err)
	} else {
		_ = f.Close()
	}
}

func TestTheLimitsOfAStore(t *testing.T) {
	s, err := newStore(config.S3Config{PrivateBucket: "a", PublicBucket: "b", PublicURL: "x", Region: "auto"}, "k", "s")
	if err != nil {
		t.Fatal(err)
	}
	client, ok := s.client.Options().HTTPClient.(*awshttp.BuildableClient)
	if !ok || client.GetTransport().ResponseHeaderTimeout != 30*time.Second || client.GetDialer().Timeout != 3*time.Second {
		t.Errorf("%+v", client)
	}
	if s.idle != 30*time.Second || s.time(0) != time.Minute || s.time(100<<20) != time.Minute+400*time.Second {
		t.Errorf("%s, %s, %s", s.idle, s.time(0), s.time(100<<20))
	}
}

func TestFetchComparesTheFingerprint(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	s := against(t, time.Hour, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-Amz-Meta-Sha256", strings.Repeat("0", 64))
		_, _ = w.Write([]byte("hello"))
	})
	if f, err := s.Fetch(t.Context(), Private, "k", 5); f != nil || err == nil || errors.Is(err, ErrUnreachable) {
		t.Errorf("%+v, %v", f, err)
	}
	if left, _ := os.ReadDir(os.TempDir()); len(left) > 0 {
		t.Errorf("left behind: %v", left)
	}
}

func TestPutSendsWhatTheStoreCompares(t *testing.T) {
	var sent, want string
	s := against(t, time.Hour, func(_ http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		sum := md5.Sum(b) //nolint:gosec // what S3 asks for
		sent, want = r.Header.Get("Content-MD5"), base64.StdEncoding.EncodeToString(sum[:])
	})
	f, err := Receive(strings.NewReader("hello"), 5)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = f.Close() }()
	if err := s.Put(t.Context(), Private, "k", f, PutOptions{}); err != nil || sent != want {
		t.Errorf("%q, want %q, %v", sent, want, err)
	}
}

func TestSweep(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("TMPDIR", dir)
	old := time.Now().Add(-2 * young)
	file := func(name string, at time.Time) string {
		name = filepath.Join(dir, name)
		if err := errors.Join(os.WriteFile(name, []byte("x"), 0o600), os.Chtimes(name, at, at)); err != nil {
			t.Fatal(err)
		}
		return name
	}
	left, fresh, foreign := file("qp-file-1", old), file("qp-file-2", time.Now()), file("other-1", old)
	link := filepath.Join(dir, "qp-file-3")
	if err := os.Symlink(foreign, link); err != nil {
		t.Fatal(err)
	}
	used, err := Receive(strings.NewReader("hello"), 5) // somebody measures it for long
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(used.Path(), old, old); err != nil {
		t.Fatal(err)
	}
	if n, err := sweep(dir); n != 1 || err != nil {
		t.Errorf("%d removed, %v", n, err)
	}
	for name, want := range map[string]bool{left: false, fresh: true, foreign: true, link: true, used.Path(): true} {
		if _, err := os.Lstat(name); (err == nil) != want {
			t.Errorf("%s: %v", name, err)
		}
	}
	// The lock is gone with the process that held it.
	path := used.Path()
	if err := syscall.Flock(int(used.file.Fd()), syscall.LOCK_UN); err != nil {
		t.Fatal(err)
	}
	if n, err := sweep(dir); n != 1 || err != nil {
		t.Errorf("%d removed, %v", n, err)
	}
	if _, err := os.Stat(path); err == nil {
		t.Error(fmt.Sprint(path, " is still there"))
	}
}
