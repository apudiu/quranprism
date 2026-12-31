package staff

import (
	"context"
	"io"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/apudiu/quranprism/api/internal/modules/audit"
	"github.com/apudiu/quranprism/api/internal/transport/http/pagination"
)

// IDInput is exported because Huma does not look into embedded types that are not.
type IDInput struct {
	ID uuid.UUID `path:"id" format:"uuid"`
}

type Output[T any] struct {
	CacheControl string `header:"Cache-Control"`
	Body         T
}

type Body[T any] struct{ Body T }

type BodyOf[T any] struct {
	IDInput
	Body T
}

// Reads is a handler that changes nothing.
func Reads[I, O any](fn func(context.Context, *I) (O, error)) func(context.Context, *I) (*Output[O], error) {
	return func(ctx context.Context, in *I) (*Output[O], error) {
		out, err := fn(ctx, in)
		if err != nil {
			return nil, err
		}
		return &Output[O]{CacheControl: "private, no-store", Body: out}, nil
	}
}

// Writes is a handler that also says who is asking, for the audit log.
func Writes[I, O any](fn func(context.Context, audit.Actor, *I) (O, error)) func(context.Context, *I) (*Output[O], error) {
	return Reads(func(ctx context.Context, in *I) (O, error) {
		who, err := audit.ActorFrom(ctx)
		if err != nil {
			var none O
			return none, err
		}
		return fn(ctx, who, in)
	})
}

// ByID is a read or a write that needs nothing but the id.
func ByID[O any](fn func(context.Context, uuid.UUID) (O, error)) func(context.Context, *IDInput) (*Output[O], error) {
	return Reads(func(ctx context.Context, in *IDInput) (O, error) { return fn(ctx, in.ID) })
}

func ChangesByID[O any](fn func(context.Context, audit.Actor, uuid.UUID) (O, error)) func(context.Context, *IDInput) (*Output[O], error) {
	return Writes(func(ctx context.Context, who audit.Actor, in *IDInput) (O, error) { return fn(ctx, who, in.ID) })
}

func Creates[B, O any](fn func(context.Context, audit.Actor, B) (O, error)) func(context.Context, *Body[B]) (*Output[O], error) {
	return Writes(func(ctx context.Context, who audit.Actor, in *Body[B]) (O, error) { return fn(ctx, who, in.Body) })
}

func ChangesWith[B, O any](fn func(context.Context, audit.Actor, uuid.UUID, B) (O, error)) func(context.Context, *BodyOf[B]) (*Output[O], error) {
	return Writes(func(ctx context.Context, who audit.Actor, in *BodyOf[B]) (O, error) {
		return fn(ctx, who, in.ID, in.Body)
	})
}

func Because[O any](fn func(context.Context, audit.Actor, uuid.UUID, string) (O, error)) func(context.Context, *BodyOf[ReasonRequest]) (*Output[O], error) {
	return Writes(func(ctx context.Context, who audit.Actor, in *BodyOf[ReasonRequest]) (O, error) {
		return fn(ctx, who, in.ID, in.Body.Reason)
	})
}

func PageOf[T any](q pagination.Query, items []T, total int64, err error) (pagination.Page[T], error) {
	return pagination.Of(q, items, total), err
}

// Uploaded says that the body of an operation is a file.
func Uploaded(op huma.Operation) huma.Operation {
	op.RequestBody = &huma.RequestBody{Required: true, Content: map[string]*huma.MediaType{
		"application/octet-stream": {Schema: &huma.Schema{Type: huma.TypeString, Format: "binary"}},
	}}
	return op
}

// FileInput only keeps the body, which the handler reads as a stream: Huma would hold
// it in memory.
type FileInput struct {
	IDInput
	stream io.Reader
}

// Stream is the body.
func (in *FileInput) Stream() io.Reader { return in.stream }

// Resolve satisfies huma.Resolver.
func (in *FileInput) Resolve(ctx huma.Context) []error {
	in.stream = ctx.BodyReader()
	return nil
}

// Switched fixes the answer of a method that disables or enables.
func Switched[O any](fn func(context.Context, audit.Actor, uuid.UUID, bool) (O, error), disabled bool) func(context.Context, audit.Actor, uuid.UUID) (O, error) {
	return func(ctx context.Context, who audit.Actor, id uuid.UUID) (O, error) { return fn(ctx, who, id, disabled) }
}

// ReasonRequest is for every decision that needs nothing but its reason.
type ReasonRequest struct {
	Reason string `json:"reason" minLength:"1" maxLength:"2000"`
}
