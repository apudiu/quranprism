package storage

import (
	"errors"
	"io"
	"os"
	"strings"
	"testing"
	"testing/iotest"
	"time"

	"github.com/apudiu/quranprism/api/internal/platform/config"
)

func TestReceive(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	f, err := Receive(strings.NewReader("hello"), 5) // just as large as allowed
	if err != nil {
		t.Fatal(err)
	}
	if want := "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"; f.SHA256 != want || f.Size != 5 {
		t.Errorf("%+v, want 5 bytes with %s", f, want)
	}
	if on, err := os.ReadFile(f.Path()); err != nil || string(on) != "hello" {
		t.Errorf("on the disk: %q, %v", on, err)
	}
	if err := f.Close(); err != nil {
		t.Error(err)
	}

	broken := errors.New("the phone went away")
	for name, c := range map[string]struct {
		r    io.Reader
		want error
	}{
		"one byte too many":        {strings.NewReader("hello!"), ErrTooLarge},
		"endless":                  {iotest.DataErrReader(endless{}), ErrTooLarge},
		"cut off":                  {io.MultiReader(strings.NewReader("hel"), iotest.ErrReader(broken)), broken},
		"cut off, says the length": {io.MultiReader(strings.NewReader("hel"), iotest.ErrReader(io.ErrUnexpectedEOF)), io.ErrUnexpectedEOF},
	} {
		if f, err := Receive(c.r, 5); f != nil || !errors.Is(err, c.want) {
			t.Errorf("%s: %v, %v, want %v", name, f, err, c.want)
		}
	}
	left, err := os.ReadDir(os.TempDir())
	if err != nil || len(left) > 0 {
		t.Errorf("files left behind: %v, %v", left, err)
	}
}

type endless struct{}

func (endless) Read(p []byte) (int, error) { return len(p), nil }

func TestCheckKey(t *testing.T) {
	for _, key := range []string{"a", "audio/0197/ab.mp3", "documents/a b.pdf"} {
		if err := checkKey(key); err != nil {
			t.Error(err)
		}
	}
	for _, key := range []string{"", "/a", "a/", "a//b", "../a", "a/../b", "./a", ".", "a\\b", "a\nb", "a\xffb", strings.Repeat("a", 1025)} {
		if checkKey(key) == nil {
			t.Errorf("%q passes", key)
		}
	}
}

func TestNewSaysWhatIsMissing(t *testing.T) {
	good := config.S3Config{PrivateBucket: "a", PublicBucket: "b", PublicURL: "https://audio.test/", AccessKey: "k", SecretKey: "s"}
	s, err := New(&config.Config{S3: good}, Requests)
	if err != nil {
		t.Fatal(err)
	}
	if got := s.PublicURL("audio/x y+/ü?.mp3"); got != "https://audio.test/audio/x%20y%2B/%C3%BC%3F.mp3" {
		t.Error(got)
	}
	for name, change := range map[string]func(*config.S3Config){
		"no public address": func(c *config.S3Config) { c.PublicURL = "" },
		"no secret":         func(c *config.S3Config) { c.SecretKey = "" },
		"one bucket":        func(c *config.S3Config) { c.PublicBucket = c.PrivateBucket },
	} {
		c := good
		change(&c)
		if _, err := New(&config.Config{S3: c}, Requests); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
	// The worker does not fall back to the keys of the API, nor the other way round.
	if _, err := New(&config.Config{S3: good}, Jobs); err == nil {
		t.Error("a worker without keys of its own")
	}
}

func TestSignedForHowLong(t *testing.T) {
	s, err := newStore(config.S3Config{PrivateBucket: "a", PublicBucket: "b", PublicURL: "x", Endpoint: "http://inside:1", BrowserEndpoint: "http://outside:2", PathStyle: true, Region: "auto"}, "k", "s")
	if err != nil {
		t.Fatal(err)
	}
	for _, d := range []time.Duration{-time.Second, 0, time.Millisecond, MaxSignedFor + time.Second} {
		if at, err := s.SignedURL(t.Context(), "k", d, ""); err == nil {
			t.Errorf("%s: %s", d, at)
		}
	}
	at, err := s.SignedURL(t.Context(), "k", 6*time.Hour, "")
	if err != nil || !strings.HasPrefix(at, "http://outside:2/a/k?") || !strings.Contains(at, "X-Amz-Expires=21600&") {
		t.Error(at, err)
	}
}
