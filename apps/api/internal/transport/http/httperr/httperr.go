// Package httperr decides what a client is told when a request fails.
//
// Every error body is a Problem (RFC 9457) with a code, which is what a program
// compares. Domain modules return an *E; anything else is a 500 whose text is
// logged and never sent, because a driver's message names tables and values.
package httperr

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/danielgtaylor/huma/v2"
)

// StatusClientClosedRequest is nginx's 499: the caller left before the answer.
// Only the access log sees it.
const StatusClientClosedRequest = 499

const internalDetail = "something went wrong on our side"

// E is a typed application error. Domain modules export these as sentinels.
type E struct {
	Status  int    // HTTP status
	Code    string // machine-readable, snake_case, stable
	Message string // for people, safe to show
	Field   string // the input it is about, as "body.password"; may be empty

	// Details name everything that was wrong when it is more than one thing. Location is
	// then what a program compares.
	Details []FieldProblem

	RetryAfter time.Duration // sent as the Retry-After header; 0 for none
}

func (e *E) Error() string { return e.Code + ": " + e.Message }

// New builds an E. Use the constructors below when the pair recurs.
func New(status int, code, message string) *E {
	return &E{Status: status, Code: code, Message: message}
}

// Invalid is a 422 about one field of the request body.
func Invalid(field, message string) *E {
	return &E{
		Status: http.StatusUnprocessableEntity, Code: "validation_failed",
		Message: message, Field: "body." + field,
	}
}

// InvalidAs is Invalid with a code of its own, for what an app explains in its own words.
func InvalidAs(code, field, message string) *E {
	e := Invalid(field, message)
	e.Code = code
	return e
}

// Unauthorized says that the caller has to sign in.
func Unauthorized() *E {
	return New(http.StatusUnauthorized, "unauthorized", "authentication required")
}

// TooManyRequests is a 429. It always says when to come back.
func TooManyRequests(code, message string, retryAfter time.Duration) *E {
	return &E{
		Status: http.StatusTooManyRequests, Code: code, Message: message,
		RetryAfter: max(retryAfter, time.Second),
	}
}

// FieldProblem is one thing wrong with what was sent. It never repeats the value,
// which can be a password.
type FieldProblem struct {
	Location string `json:"location" example:"body.email" doc:"Where, as a path into the request."`
	Message  string `json:"message"`
}

// Problem is the body of every error.
type Problem struct {
	Title     string         `json:"title" example:"Unprocessable Entity"`
	Status    int            `json:"status" example:"422"`
	Detail    string         `json:"detail" doc:"What happened, for people. May be reworded."`
	Code      string         `json:"code" example:"validation_failed" doc:"What happened, for a program to compare. Stable."`
	Errors    []FieldProblem `json:"errors,omitempty" doc:"What was wrong with single fields."`
	RequestID string         `json:"request_id,omitempty" doc:"On a 5xx: finds the cause in the logs."`

	cause      error
	retryAfter time.Duration
}

var (
	_ huma.StatusError       = (*Problem)(nil)
	_ huma.ContentTypeFilter = (*Problem)(nil)
)

func (p *Problem) Error() string  { return p.Detail }
func (p *Problem) GetStatus() int { return p.Status }

// Cause is what really happened. It is for the log only.
func (p *Problem) Cause() error { return p.cause }

// ContentType marks the body as a problem.
func (p *Problem) ContentType(ct string) string {
	if ct == "application/json" {
		return "application/problem+json"
	}
	return ct
}

// From turns any error into the body that is sent.
func From(err error) *Problem {
	var p *Problem
	if errors.As(err, &p) {
		return p
	}
	var e *E
	if errors.As(err, &e) {
		out := problem(e.Status, e.Code, e.Message)
		if e.Field != "" {
			out.Errors = []FieldProblem{{Location: e.Field, Message: e.Message}}
		}
		out.Errors = append(out.Errors, e.Details...)
		out.retryAfter = e.RetryAfter
		return out
	}
	var out *Problem
	switch {
	case errors.Is(err, context.Canceled):
		out = problem(StatusClientClosedRequest, "request_cancelled", "the request was cancelled")
	case errors.Is(err, context.DeadlineExceeded):
		out = problem(http.StatusServiceUnavailable, "service_unavailable", "the service took too long to answer; try again in a moment")
		out.retryAfter = 5 * time.Second
	default:
		out = problem(http.StatusInternalServerError, "internal", internalDetail)
	}
	out.cause = err
	return out
}

// Of has the signature of huma.NewError and replaces it, so that Huma's own
// failures, such as a body that does not fit its schema, look like ours.
func Of(status int, msg string, errs ...error) huma.StatusError {
	if status == http.StatusInternalServerError {
		// A handler returned something Huma does not know. From does.
		if len(errs) == 1 && errs[0] != nil {
			return From(errs[0])
		}
		return From(errors.Join(append([]error{errors.New(msg)}, errs...)...))
	}
	p := problem(status, codeFor(status), msg)
	for _, err := range errs {
		var d huma.ErrorDetailer
		if errors.As(err, &d) {
			p.Errors = append(p.Errors, withoutValue(d.ErrorDetail()))
		} else if err != nil {
			p.cause = errors.Join(p.cause, err)
		}
	}
	return p
}

// withoutValue drops what was sent. For a body that is no JSON, Huma's text quotes
// it as well, so only the place is kept.
func withoutValue(d *huma.ErrorDetail) FieldProblem {
	out := FieldProblem{Location: d.Location, Message: d.Message}
	if _, raw := d.Value.(string); raw && d.Location == "body" {
		out.Message = "this cannot be read"
	}
	return out
}

func problem(status int, code, detail string) *Problem {
	title := http.StatusText(status)
	if status == StatusClientClosedRequest {
		title = "Client Closed Request"
	}
	return &Problem{Title: title, Status: status, Code: code, Detail: detail}
}

func codeFor(status int) string {
	switch status {
	case http.StatusBadRequest:
		return "bad_request"
	case http.StatusNotFound:
		return "not_found"
	case http.StatusMethodNotAllowed:
		return "method_not_allowed"
	case http.StatusNotAcceptable:
		return "not_acceptable"
	case http.StatusRequestTimeout:
		return "request_timeout"
	case http.StatusRequestEntityTooLarge:
		return "body_too_large"
	case http.StatusUnsupportedMediaType:
		return "unsupported_media_type"
	case http.StatusUnprocessableEntity:
		return "validation_failed"
	}
	return fmt.Sprintf("http_%d", status)
}

// Write is for middleware and the router, which run outside Huma.
func Write(w http.ResponseWriter, r *http.Request, log *slog.Logger, requestID string, err error) {
	p := From(err)
	p.Finish(r.Context(), log, requestID, w.Header().Set)
	w.Header().Set("Content-Type", p.ContentType("application/json"))
	w.WriteHeader(p.Status)
	_ = json.NewEncoder(w).Encode(p)
}

// Finish adds what the client needs to report a failure of ours or to try again, and
// logs the cause.
func (p *Problem) Finish(ctx context.Context, log *slog.Logger, requestID string, setHeader func(name, value string)) {
	if p.retryAfter > 0 {
		setHeader("Retry-After", strconv.Itoa(int(math.Ceil(p.retryAfter.Seconds()))))
	}
	if p.Status >= http.StatusInternalServerError {
		p.RequestID = requestID
	}
	if p.cause == nil || p.Status == StatusClientClosedRequest {
		return
	}
	level := slog.LevelWarn
	if p.Status == http.StatusInternalServerError {
		level = slog.LevelError
	}
	log.Log(ctx, level, "request failed", "status", p.Status, "request_id", requestID, "err", p.cause)
}
