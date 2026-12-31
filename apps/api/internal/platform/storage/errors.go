package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	smithy "github.com/aws/smithy-go"
	smithyhttp "github.com/aws/smithy-go/transport/http"
)

// What a caller can do something about. Any other error is a fault of the setup, such as
// a wrong key or a bucket that does not exist.
var (
	ErrNotFound    = errors.New("there is no such file")
	ErrExists      = errors.New("another file has this key")
	ErrUnreachable = errors.New("the file store does not answer") // try again later
	ErrTooLarge    = errors.New("the file is too large")
)

// failed puts one of our errors around what the client says. outer is the context of the
// caller: when that has ended, the store is not to blame.
func (s *Store) failed(ctx context.Context, what, key string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("storage: %s %q: %w", what, key, classify(ctx, err))
}

func classify(ctx context.Context, err error) error {
	if errors.Is(ctx.Err(), context.Canceled) {
		return errors.Join(ctx.Err(), err)
	}
	var api smithy.APIError
	if errors.As(err, &api) {
		switch api.ErrorCode() {
		case "NoSuchKey", "NotFound":
			return errors.Join(ErrNotFound, err)
		case "SlowDown", "RequestTimeout", "InternalError", "ServiceUnavailable":
			return errors.Join(ErrUnreachable, err)
		}
	}
	var answer *smithyhttp.ResponseError
	if errors.As(err, &answer) && answer.Response != nil {
		if code := answer.HTTPStatusCode(); code >= 500 || code == http.StatusTooManyRequests || code < 300 {
			return errors.Join(ErrUnreachable, err) // below 300: it broke off in the middle
		}
		return err
	}
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, io.ErrUnexpectedEOF) {
		return errors.Join(ErrUnreachable, err)
	}
	return err
}

// taken says that a file is at this key already, or that somebody writes it right now.
func taken(err error) bool {
	var api smithy.APIError
	return errors.As(err, &api) && (api.ErrorCode() == "PreconditionFailed" || api.ErrorCode() == "ConditionalRequestConflict")
}

// withoutNotFound keeps a missing bucket from passing for a missing file.
func withoutNotFound(err error) error {
	if errors.Is(err, ErrNotFound) {
		return errors.New("it does not exist")
	}
	return err
}

// body says of a stream that broke off, or stands still, that the store is not reachable.
type body struct {
	io.ReadCloser
	ctx    context.Context // of the caller
	cancel context.CancelFunc
	idle   time.Duration
}

func (b *body) Read(p []byte) (int, error) {
	// Only while somebody reads: how long the caller takes between two reads is its own affair.
	still := time.AfterFunc(b.idle, b.cancel)
	n, err := b.ReadCloser.Read(p)
	still.Stop()
	if err == nil || err == io.EOF {
		return n, err
	}
	if ended := b.ctx.Err(); ended != nil {
		return n, ended
	}
	return n, errors.Join(ErrUnreachable, err)
}

func (b *body) Close() error {
	defer b.cancel()
	return b.ReadCloser.Close()
}
