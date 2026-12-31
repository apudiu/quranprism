//go:build integration

package storage_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/platform/config"
	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/platform/storage/storagetest"
)

func received(t *testing.T, content string) *storage.File {
	t.Helper()
	f, err := storage.Receive(strings.NewReader(content), 50<<20)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = f.Close() })
	return f
}

func newKey() string { return "audio/" + uuid.NewString() + "/a b+ü%41.mp3" }

var mp3 = storage.PutOptions{ContentType: "audio/mpeg", CacheControl: "public, max-age=60"}

func read(t *testing.T, s *storage.Store, b storage.Bucket, key string) string {
	t.Helper()
	r, _, err := s.Get(t.Context(), b, key)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = r.Close() }()
	got, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	return string(got)
}

func TestAFileGoesInAndComesOut(t *testing.T) {
	s, key := storagetest.Open(t, storage.Requests), newKey()
	f := received(t, "hello")
	for range 2 { // the second time as by a job that runs again
		if err := s.Put(t.Context(), storage.Private, key, f, mp3); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Put(t.Context(), storage.Private, key, received(t, "other"), mp3); !errors.Is(err, storage.ErrExists) {
		t.Errorf("other content at the same key: %v", err)
	}
	if got := read(t, s, storage.Private, key); got != "hello" {
		t.Errorf("read %q", got)
	}
	head, err := s.Head(t.Context(), storage.Private, key)
	if err != nil || head.Size != 5 || head.SHA256 != f.SHA256 || head.ContentType != "audio/mpeg" || time.Since(head.Modified) > time.Minute {
		t.Errorf("%+v, %v", head, err)
	}
	fetched, err := s.Fetch(t.Context(), storage.Private, key, 5)
	if err != nil {
		t.Fatal(err)
	}
	if fetched.SHA256 != f.SHA256 {
		t.Error(fetched)
	}
	_ = fetched.Close()
	if _, err := s.Fetch(t.Context(), storage.Private, key, 4); !errors.Is(err, storage.ErrTooLarge) {
		t.Errorf("larger than expected: %v", err)
	}
}

// The store compares what arrives with what we meant to send, and keeps nothing else.
func TestDamagedOnTheWay(t *testing.T) {
	s, key, f := storagetest.Open(t, storage.Requests), newKey(), received(t, "hello")
	f.Damage()
	if err := s.Put(t.Context(), storage.Private, key, f, mp3); err == nil || errors.Is(err, storage.ErrExists) {
		t.Errorf("stored: %v", err)
	}
	if _, err := s.Head(t.Context(), storage.Private, key); !errors.Is(err, storage.ErrNotFound) {
		t.Errorf("it is there: %v", err)
	}
}

func TestWhatIsNotThere(t *testing.T) {
	s, ctx := storagetest.Open(t, storage.Jobs), t.Context()
	key := newKey()
	_, _, get := s.Get(ctx, storage.Private, key)
	_, head := s.Head(ctx, storage.Private, key)
	for what, err := range map[string]error{"get": get, "head": head, "copy": s.Copy(ctx, storage.Private, storage.Public, key)} {
		if !errors.Is(err, storage.ErrNotFound) {
			t.Errorf("%s: %v", what, err)
		}
	}
	if err := s.Delete(ctx, storage.Private, key); err != nil {
		t.Errorf("delete: %v", err)
	}

	// A bucket that is not there is a fault of the setup. Whoever takes it for a missing
	// file would believe that nothing is public.
	c := storagetest.Config(t)
	c.PrivateBucket, c.WorkerAccessKey, c.WorkerSecretKey = "qp-nowhere", c.SetupAccessKey, c.SetupSecretKey
	s, err := storage.New(&config.Config{S3: c}, storage.Jobs)
	if err != nil {
		t.Fatal(err)
	}
	_, _, get = s.Get(ctx, storage.Private, key)
	_, head = s.Head(ctx, storage.Private, key)
	for what, err := range map[string]error{"get": get, "head": head} {
		if err == nil || errors.Is(err, storage.ErrNotFound) || errors.Is(err, storage.ErrUnreachable) {
			t.Errorf("%s without a bucket: %v", what, err)
		}
	}
	for _, err := range s.List(ctx, storage.Private, "") {
		if err == nil {
			t.Error("list without a bucket")
		}
	}
}

func TestRights(t *testing.T) {
	ctx, key := t.Context(), newKey()
	requests, jobs := storagetest.Open(t, storage.Requests), storagetest.Open(t, storage.Jobs)
	f := received(t, "hello")
	if err := requests.Put(ctx, storage.Private, key, f, mp3); err != nil {
		t.Fatal(err)
	}
	for what, err := range map[string]error{
		"delete from private": requests.Delete(ctx, storage.Private, key),
		"delete from public":  requests.Delete(ctx, storage.Public, key),
		"put into public":     requests.Put(ctx, storage.Public, key, f, mp3),
		"copy into public":    requests.Copy(ctx, storage.Private, storage.Public, key),
	} {
		if err == nil || errors.Is(err, storage.ErrNotFound) || errors.Is(err, storage.ErrUnreachable) {
			t.Errorf("what serves requests may %s: %v", what, err)
		}
	}
	if got := read(t, requests, storage.Private, key); got != "hello" {
		t.Error(got)
	}
	// Nobody gets at it without a key, and the step may run again without opening it.
	if err := storage.Setup(ctx, storagetest.Config(t)); err != nil {
		t.Fatal(err)
	}
	c := storagetest.Config(t)
	for _, at := range []string{c.Endpoint + "/qp-private/" + key, c.Endpoint + "/qp-private/", c.Endpoint + "/qp-public/"} {
		if res := get(t, at, nil); res.StatusCode != 403 {
			t.Errorf("%s: %d", at, res.StatusCode)
		}
	}
	if err := jobs.Delete(ctx, storage.Private, key); err != nil {
		t.Error(err)
	}
	if _, err := jobs.Head(ctx, storage.Private, key); !errors.Is(err, storage.ErrNotFound) {
		t.Errorf("deleted: %v", err)
	}
}

type answer struct {
	*http.Response
	body string
}

func get(t *testing.T, at string, header http.Header) answer {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, at, nil)
	if err != nil {
		t.Fatal(err)
	}
	for k := range header {
		req.Header.Set(k, header.Get(k))
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	all, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return answer{res, string(all)}
}

// Browsers play audio by ranges, from any page.
func TestPublicFilesByRange(t *testing.T) {
	s, key := storagetest.Open(t, storage.Jobs), newKey()
	content := strings.Repeat("0123456789", 100_000)
	if err := s.Put(t.Context(), storage.Private, key, received(t, content), mp3); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := s.Copy(t.Context(), storage.Private, storage.Public, key); err != nil {
			t.Fatal(err)
		}
	}
	at := s.PublicURL(key)
	for ask, want := range map[string]struct {
		status int
		about  string
		body   string
	}{
		"":                    {200, "", content},
		"bytes=0-":            {206, "bytes 0-999999/1000000", content}, // how a browser begins
		"bytes=0-1":           {206, "bytes 0-1/1000000", "01"},         // how Safari begins
		"bytes=999995-":       {206, "bytes 999995-999999/1000000", "56789"},
		"bytes=-3":            {206, "bytes 999997-999999/1000000", "789"},
		"bytes=500001-500003": {206, "bytes 500001-500003/1000000", "123"},
		"bytes=1000000-":      {416, "bytes */1000000", ""},
	} {
		res := get(t, at, http.Header{"Range": {ask}, "Origin": {"https://a.test"}})
		if ask == "" {
			res = get(t, at, http.Header{"Origin": {"https://a.test"}})
		}
		if res.StatusCode != want.status || res.Header.Get("Content-Range") != want.about || want.status != 416 && res.body != want.body {
			t.Errorf("%q: %d, %q, %d bytes", ask, res.StatusCode, res.Header.Get("Content-Range"), len(res.body))
		}
		if o := res.Header.Get("Access-Control-Allow-Origin"); o != "*" && o != "https://a.test" {
			t.Errorf("%q: origin %q", ask, o)
		}
		if want.status != 416 && (res.Header.Get("Content-Type") != "audio/mpeg" || res.Header.Get("Cache-Control") != mp3.CacheControl || res.Header.Get("Accept-Ranges") != "bytes") {
			t.Errorf("%q: %v", ask, res.Header)
		}
	}
	// Read, and nothing else.
	for method, want := range map[string]bool{"GET": true, "HEAD": true, "PUT": false, "DELETE": false, "POST": false} {
		req, err := http.NewRequestWithContext(t.Context(), http.MethodOptions, at, nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Origin", "https://a.test")
		req.Header.Set("Access-Control-Request-Method", method)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if got := res.StatusCode < 300 && strings.Contains(res.Header.Get("Access-Control-Allow-Methods"), method); got != want {
			t.Errorf("a page may %s: %v (%d, %v)", method, got, res.StatusCode, res.Header)
		}
	}
	// Another file under the key of a public one does not replace it.
	other := newKey()
	if err := s.Put(t.Context(), storage.Public, other, received(t, "first"), mp3); err != nil {
		t.Fatal(err)
	}
	if err := s.Put(t.Context(), storage.Private, other, received(t, "second"), mp3); err != nil {
		t.Fatal(err)
	}
	if err := s.Copy(t.Context(), storage.Private, storage.Public, other); !errors.Is(err, storage.ErrExists) {
		t.Errorf("copy over another file: %v", err)
	}
}

func TestSignedAddressEnds(t *testing.T) {
	s, key := storagetest.Open(t, storage.Requests), newKey()
	if err := s.Put(t.Context(), storage.Private, key, received(t, "hello"), mp3); err != nil {
		t.Fatal(err)
	}
	at, err := s.SignedURL(t.Context(), key, 2*time.Second, "")
	if err != nil {
		t.Fatal(err)
	}
	if res := get(t, at, http.Header{"Range": {"bytes=1-2"}}); res.StatusCode != 206 || res.body != "el" {
		t.Errorf("%d %s", res.StatusCode, res.body)
	}
	if res := get(t, strings.Replace(at, "X-Amz-Expires=2&", "X-Amz-Expires=9&", 1), nil); res.StatusCode != 403 {
		t.Errorf("a longer life, written into it by hand: %d", res.StatusCode)
	}
	time.Sleep(3 * time.Second)
	if res := get(t, at, nil); res.StatusCode != 403 {
		t.Errorf("after its end: %d", res.StatusCode)
	}
}

func TestListGoesThroughAllPages(t *testing.T) {
	s, prefix := storagetest.Open(t, storage.Jobs), "list/"+uuid.NewString()+"/"
	f := received(t, "x")
	var wg sync.WaitGroup
	next := make(chan int)
	for range 16 {
		wg.Go(func() {
			for i := range next {
				if err := s.Put(t.Context(), storage.Private, fmt.Sprintf("%s%04d", prefix, i), f, mp3); err != nil {
					t.Error(err)
				}
			}
		})
	}
	for i := range 1005 { // a page has 1,000
		next <- i
	}
	close(next)
	wg.Wait()
	n := 0
	for o, err := range s.List(t.Context(), storage.Private, prefix) {
		if want := fmt.Sprintf("%s%04d", prefix, n); err != nil || o.Key != want || o.Size != 1 {
			t.Fatalf("%+v, %v, want %s", o, err, want)
		}
		n++
	}
	if n != 1005 {
		t.Errorf("%d files", n)
	}
	for o, err := range s.List(t.Context(), storage.Private, prefix+"none") {
		t.Errorf("in an empty list: %+v, %v", o, err)
	}
}

func TestTwoProcessesWriteOneKey(t *testing.T) {
	for _, c := range []struct {
		name string
		body func(int) string
		won  int
	}{
		{"the same file", func(int) string { return "same" }, 8},
		{"different files", func(i int) string { return fmt.Sprint("file ", i) }, 1},
	} {
		key := newKey()
		var won atomic.Int32
		var wg sync.WaitGroup
		for i := range 8 {
			s, f := storagetest.Open(t, storage.Jobs), received(t, c.body(i))
			wg.Go(func() {
				switch err := s.Put(t.Context(), storage.Private, key, f, mp3); {
				case err == nil:
					won.Add(1)
				case !errors.Is(err, storage.ErrExists):
					t.Errorf("%s: %v", c.name, err)
				}
			})
		}
		wg.Wait()
		if int(won.Load()) != c.won {
			t.Errorf("%s: %d were told that theirs is stored, want %d", c.name, won.Load(), c.won)
		}
		s := storagetest.Open(t, storage.Jobs)
		if head, err := s.Head(t.Context(), storage.Private, key); err != nil || head.SHA256 != received(t, read(t, s, storage.Private, key)).SHA256 {
			t.Errorf("%s: what lies there is not what it says: %+v, %v", c.name, head, err)
		}
	}
}

// line stands between us and the store, and can be cut.
type line struct {
	net.Listener
	to    string
	after atomic.Int64 // cut each connection after so many bytes in one direction; 0 is never
	mu    sync.Mutex
	open  map[net.Conn]bool
	down  bool
}

func newLine(t *testing.T, to string) *line {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	x := &line{Listener: l, to: to, open: map[net.Conn]bool{}}
	t.Cleanup(func() { _ = l.Close(); x.setDown(true) })
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go x.join(c)
		}
	}()
	return x
}

func (x *line) join(c net.Conn) {
	defer func() { _ = c.Close() }()
	s, err := net.Dial("tcp", x.to)
	if err != nil {
		return
	}
	defer func() { _ = s.Close() }()
	x.mu.Lock()
	if x.down {
		x.mu.Unlock()
		return
	}
	x.open[c] = true
	x.mu.Unlock()
	done := make(chan struct{}, 2)
	pipe := func(to, from net.Conn) {
		if n := x.after.Load(); n > 0 {
			_, _ = io.CopyN(to, from, n)
		} else {
			_, _ = io.Copy(to, from)
		}
		done <- struct{}{}
	}
	go pipe(s, c)
	go pipe(c, s)
	<-done
}

func (x *line) setDown(down bool) {
	x.mu.Lock()
	defer x.mu.Unlock()
	x.down = down
	for c := range x.open {
		_ = c.Close()
	}
	clear(x.open)
}

func TestTheStoreIsGoneForAWhile(t *testing.T) {
	c := storagetest.Config(t)
	l := newLine(t, strings.TrimPrefix(c.Endpoint, "http://"))
	c.Endpoint = "http://" + l.Addr().String()
	s, err := storage.New(&config.Config{S3: c}, storage.Jobs)
	if err != nil {
		t.Fatal(err)
	}
	ctx, key, f := t.Context(), newKey(), received(t, strings.Repeat("0123456789", 100_000))
	if err := s.Put(ctx, storage.Private, key, f, mp3); err != nil {
		t.Fatal(err)
	}

	l.setDown(true)
	begin := time.Now()
	_, _, getting := s.Get(ctx, storage.Private, key)
	_, heading := s.Head(ctx, storage.Private, key)
	failed := map[string]error{
		"get": getting, "head": heading,
		"put":    s.Put(ctx, storage.Private, newKey(), f, mp3),
		"copy":   s.Copy(ctx, storage.Private, storage.Public, key),
		"delete": s.Delete(ctx, storage.Private, key),
	}
	for _, err := range s.List(ctx, storage.Private, key) {
		failed["list"] = err
	}
	if len(failed) != 6 {
		t.Error("an empty list, as if nothing was there")
	}
	for what, err := range failed {
		if !errors.Is(err, storage.ErrUnreachable) || errors.Is(err, storage.ErrNotFound) {
			t.Errorf("%s: %v", what, err)
		}
	}
	if d := time.Since(begin); d > 40*time.Second {
		t.Errorf("it took %s to say so", d)
	}

	// Back again: the same Store goes on, and nothing was lost.
	l.setDown(false)
	if got := read(t, s, storage.Private, key); len(got) != 1_000_000 {
		t.Errorf("%d bytes", len(got))
	}

	// A line that breaks in the middle of a transfer.
	l.setDown(true)
	l.setDown(false)
	l.after.Store(300_000)
	half := newKey()
	if err := s.Put(ctx, storage.Private, half, f, mp3); !errors.Is(err, storage.ErrUnreachable) {
		t.Errorf("put, cut in the middle: %v", err)
	}
	if fetched, err := s.Fetch(ctx, storage.Private, key, 2_000_000); fetched != nil || !errors.Is(err, storage.ErrUnreachable) {
		t.Errorf("fetch, cut in the middle: %v", err)
	}
	l.after.Store(0)
	l.setDown(true)
	l.setDown(false)
	if _, err := s.Head(ctx, storage.Private, half); !errors.Is(err, storage.ErrNotFound) {
		t.Errorf("half a file was stored: %v", err)
	}

	// It takes the request and says nothing.
	silent, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = silent.Close() }()
	c.Endpoint = "http://" + silent.Addr().String()
	if s, err = storage.New(&config.Config{S3: c}, storage.Jobs); err != nil {
		t.Fatal(err)
	}
	short, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
	defer cancel()
	if _, err := s.Head(short, storage.Private, key); !errors.Is(err, storage.ErrUnreachable) {
		t.Errorf("no answer: %v", err)
	}
	// The caller gives up: the store is not to blame.
	gone, cancel := context.WithCancel(ctx)
	time.AfterFunc(300*time.Millisecond, cancel)
	if err := s.Put(gone, storage.Private, key, f, mp3); !errors.Is(err, context.Canceled) || errors.Is(err, storage.ErrUnreachable) {
		t.Errorf("cancelled: %v", err)
	}

	// Nobody listens there at all.
	_ = silent.Close()
	if _, err := s.Head(ctx, storage.Private, key); !errors.Is(err, storage.ErrUnreachable) {
		t.Errorf("nobody there: %v", err)
	}
}

// 5 MB for each Ayah that a file covers (REC-11) is for whoever takes the upload to ask for.
func TestAFileOfSixMegabytes(t *testing.T) {
	six := bytes.Repeat([]byte("abcdef"), 1<<20)
	if _, err := storage.Receive(bytes.NewReader(six), 5<<20); !errors.Is(err, storage.ErrTooLarge) {
		t.Errorf("for one Ayah: %v", err)
	}
	f, err := storage.Receive(bytes.NewReader(six), 2*5<<20)
	if err != nil {
		t.Fatalf("for two: %v", err)
	}
	t.Cleanup(func() { _ = f.Close() })
	s, key := storagetest.Open(t, storage.Requests), newKey()
	if err := s.Put(t.Context(), storage.Private, key, f, mp3); err != nil {
		t.Fatal(err)
	}
	if got := read(t, s, storage.Private, key); got != string(six) {
		t.Errorf("%d bytes came back", len(got))
	}
}
