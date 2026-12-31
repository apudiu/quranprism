package staff

import (
	"context"
	"errors"
	"io"
	"net/http"
	"path"
	"strings"
	"time"
	"unicode"

	"github.com/apudiu/quranprism/api/internal/platform/storage"
	"github.com/apudiu/quranprism/api/internal/transport/http/httperr"
)

var (
	errUploadBroken = httperr.New(http.StatusBadRequest, "upload_broken", "the file did not arrive to its end")
	errStoreAway    = &httperr.E{
		Status: http.StatusServiceUnavailable, Code: "files_unavailable",
		Message: "the file store does not answer, try again in a moment", RetryAfter: 10 * time.Second,
	}
)

// receiving remembers that it was the sender who failed, and not our disk.
type receiving struct {
	io.Reader
	failed bool
}

func (r *receiving) Read(p []byte) (int, error) {
	n, err := r.Reader.Read(p)
	r.failed = r.failed || err != nil && !errors.Is(err, io.EOF)
	return n, err
}

// Receive takes the body of a request to our disk. The caller closes the file.
func Receive(body io.Reader, limit int64, tooLarge error) (*storage.File, error) {
	from := &receiving{Reader: body}
	f, err := storage.Receive(from, limit)
	switch {
	case errors.Is(err, storage.ErrTooLarge):
		return nil, tooLarge
	case err != nil && from.failed:
		return nil, errUploadBroken
	}
	return f, err
}

// StoreError answers "later" when the store cannot be reached.
func StoreError(err error) error {
	if errors.Is(err, storage.ErrUnreachable) {
		return errors.Join(errStoreAway, err)
	}
	return err
}

// DocumentFor is how long the address of a document works.
const DocumentFor = 5 * time.Minute

// DocumentAddress leads to a file for a few minutes. Whoever has it can read the file.
type DocumentAddress struct {
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expires_at"`
}

// AddressOf signs the address of a file in the private bucket. With a name in download a
// browser saves it under that, and never shows it.
func AddressOf(ctx context.Context, files *storage.Store, key string, valid time.Duration, download string) (DocumentAddress, error) {
	ends := time.Now().Add(valid)
	url, err := files.SignedURL(ctx, key, valid, download)
	return DocumentAddress{URL: url, ExpiresAt: ends}, err
}

// FileName leaves out what is not seen in a name, or shows another one than there is: line
// breaks, control characters and marks of direction.
func FileName(s string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.In(r, unicode.Zl, unicode.Zp, unicode.Bidi_Control) {
			return -1
		}
		return r
	}, s))
}

// DownloadName ends in what the file is, whatever its sender called it.
func DownloadName(name, ending string) string {
	if is := strings.ToLower(path.Ext(name)); is == ending || is == ".jpeg" && ending == ".jpg" {
		return name
	}
	return name + ending
}
