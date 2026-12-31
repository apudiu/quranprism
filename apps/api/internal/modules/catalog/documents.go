package catalog

import (
	"bytes"
	"context"
	"errors"
	"image"
	_ "image/jpeg" // to look into pictures
	_ "image/png"
	"io"
	"net/mail"
	"os"
	"path"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/platform/storage"
)

// The documents behind the permissions: letters, mails and saved pages. They lie in the
// private bucket under their fingerprints, and nobody reads one but through an address that
// ends after a few minutes.
const (
	maxDocument = 20 << 20
	documentFor = 5 * time.Minute
)

// PermissionDocument names an uploaded document for the record that is written next.
type PermissionDocument struct {
	Document    string `json:"document" doc:"What the record has to say in its field of the same name."`
	ContentType string `json:"content_type" example:"application/pdf"`
	Bytes       int64  `json:"bytes"`
}

// DocumentAddress leads to a document for a few minutes. Whoever has it can read it.
type DocumentAddress struct {
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expires_at"`
}

func documentKey(source uuid.UUID, name string) string {
	return "permissions/" + source.String() + "/" + name
}

var documentName = regexp.MustCompile(`^[0-9a-f]{64}\.(pdf|jpg|png|eml)$`)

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

// ReceiveDocument stores the document of a permission that is about to be written down. The
// same file again is the same document.
func (s *Service) ReceiveDocument(ctx context.Context, source uuid.UUID, body io.Reader) (PermissionDocument, error) {
	if of, err := s.Source(ctx, source); err != nil {
		return PermissionDocument{}, err
	} else if of.PurgeAskedAt != nil {
		return PermissionDocument{}, errPurged
	}
	from := &receiving{Reader: body}
	f, err := storage.Receive(from, maxDocument)
	switch {
	case errors.Is(err, storage.ErrTooLarge):
		return PermissionDocument{}, errDocumentTooLarge
	case err != nil && from.failed:
		return PermissionDocument{}, errUploadBroken
	case err != nil:
		return PermissionDocument{}, err
	}
	defer func() { _ = f.Close() }()
	ending, contentType, err := kindOf(f.Path())
	if err != nil {
		return PermissionDocument{}, err
	}
	name := f.SHA256 + ending
	if err := s.files.Put(ctx, storage.Private, documentKey(source, name), f, storage.PutOptions{ContentType: contentType}); err != nil {
		return PermissionDocument{}, storeError(err)
	}
	return PermissionDocument{Document: name, ContentType: contentType, Bytes: f.Size}, nil
}

// document looks up what was uploaded. The Source is part of the key, so nobody can take the
// letter of one for the permission of another.
func (s *Service) document(ctx context.Context, source uuid.UUID, name string) (storage.Object, error) {
	if !documentName.MatchString(name) {
		return storage.Object{}, errDocumentMissing
	}
	o, err := s.files.Head(ctx, storage.Private, documentKey(source, name))
	if errors.Is(err, storage.ErrNotFound) {
		return o, errDocumentMissing
	}
	return o, storeError(err)
}

// DocumentOf is an address of the document of a record.
func (s *Service) DocumentOf(ctx context.Context, record uuid.UUID) (DocumentAddress, error) {
	row, err := s.q.GetPermissionRecord(ctx, record)
	if row, err = held(row, err, errRecordNotFound); err != nil {
		return DocumentAddress{}, err
	}
	ends := time.Now().Add(documentFor)
	url, err := s.files.SignedURL(ctx, row.DocumentKey, documentFor, downloadName(row.DocumentName, path.Ext(row.DocumentKey)))
	return DocumentAddress{URL: url, ExpiresAt: ends}, err
}

func storeError(err error) error {
	if errors.Is(err, storage.ErrUnreachable) {
		return errors.Join(errStoreAway, err)
	}
	return err
}

// Decoding takes up to eight bytes for each point, so a picture has a limit, and only one is
// decoded at a time. A page of A4 at 600 points to the inch has 35 million.
const maxPoints = 40_000_000

var decoding sync.Mutex

func isWholePicture(raw []byte, size image.Config) bool {
	if size.Width < 1 || size.Height < 1 || size.Width > maxPoints/size.Height {
		return false
	}
	decoding.Lock()
	defer decoding.Unlock()
	_, _, err := image.Decode(bytes.NewReader(raw))
	return err == nil
}

// fileNameOf leaves out what is not seen in a name, or shows another one than there is: line
// breaks, control characters and marks of direction.
func fileNameOf(s string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.In(r, unicode.Zl, unicode.Zp, unicode.Bidi_Control) {
			return -1
		}
		return r
	}, s))
}

// downloadName ends in what the file is, whatever its sender called it.
func downloadName(name, ending string) string {
	if is := strings.ToLower(path.Ext(name)); is == ending || is == ".jpeg" && ending == ".jpg" {
		return name
	}
	return name + ending
}

// kindOf says what a file is by what is in it, whatever its sender called it.
func kindOf(file string) (ending, contentType string, err error) {
	raw, err := os.ReadFile(file) //nolint:gosec // a name of ours, 20 MB at most
	if err != nil {
		return "", "", err
	}
	if bytes.HasPrefix(raw, []byte("%PDF-")) {
		// The mark at the end is missing when half of the file is.
		if end := raw[max(0, len(raw)-1024):]; bytes.Contains(end, []byte("%%EOF")) {
			return ".pdf", "application/pdf", nil
		}
		return "", "", errDocumentUnusable
	}
	if size, format, err := image.DecodeConfig(bytes.NewReader(raw)); err == nil {
		if !isWholePicture(raw, size) {
			return "", "", errDocumentUnusable
		}
		return map[string]string{"jpeg": ".jpg", "png": ".png"}[format], "image/" + format, nil
	}
	if m, err := mail.ReadMessage(bytes.NewReader(raw)); err == nil && !slices.Contains(raw, 0) {
		_, noDate := m.Header.Date()
		_, noFrom := m.Header.AddressList("From")
		if noDate == nil && noFrom == nil {
			return ".eml", "message/rfc822", nil
		}
	}
	return "", "", errDocumentUnusable
}
