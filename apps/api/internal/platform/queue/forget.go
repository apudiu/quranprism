package queue

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
)

// Forget deletes every job that names one of the ids or addresses, which may be none: in its
// arguments, or in what it failed with. River keeps jobs that are over for days, and those that
// wait for weeks. One that runs cannot be deleted. It says how many are still there, and the
// caller comes back until there are none. self is the job that calls, or 0: it may name them
// itself, and would wait for its own end for ever.
func Forget(ctx context.Context, tx pgx.Tx, self int64, ids []uuid.UUID, addresses ...string) (left int, err error) {
	texts := make([]string, len(ids))
	for i, id := range ids {
		texts[i] = id.String()
	}
	whole := slices.Clone(texts)
	for _, address := range addresses {
		whole = append(whole, strings.ToLower(address))
	}
	// An address has to be the whole of a value: "b@x.test" also stands in "ab@x.test". One
	// pass, since nothing leads to these jobs but reading them all. One that ran when it began
	// is counted, also if it has ended since.
	const sql = `WITH named AS MATERIALIZED (
			SELECT id FROM river_job WHERE id <> $3 AND (
				EXISTS (SELECT 1 FROM jsonb_path_query(args, 'strict $.**') v
					WHERE jsonb_typeof(v) = 'string' AND lower(v #>> '{}') = ANY ($1::TEXT[]))
				OR errors::TEXT LIKE ANY (SELECT '%' || t || '%' FROM unnest($2::TEXT[]) t))),
		gone AS (DELETE FROM river_job j USING named n WHERE j.id = n.id AND j.state <> 'running' RETURNING j.id)
		SELECT COUNT(*) FROM named WHERE id NOT IN (SELECT id FROM gone)`
	if err := tx.QueryRow(ctx, sql, whole, texts, self).Scan(&left); err != nil {
		return 0, fmt.Errorf("queue: forget: %w", err)
	}
	return left, nil
}

// Discreet are what every client that does jobs needs: River keeps the text of an error with the
// job, for days, and that of the store or of a mail server names a key or an address. Whom a job
// is about stands in its arguments, where Forget finds it.
func Discreet() []rivertype.Middleware { return []rivertype.Middleware{&discreet{}} }

type discreet struct{ river.MiddlewareDefaults }

func (*discreet) Work(ctx context.Context, _ *rivertype.JobRow, do func(context.Context) error) error {
	err := do(ctx)
	if err == nil {
		return nil
	}
	if text := err.Error(); names.MatchString(text) {
		return unnamed{names.ReplaceAllString(text, "(…)"), err}
	}
	return err
}

var names = regexp.MustCompile(`(?i)[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[^\s<>"'(),:;=\[\]]+@[^\s<>"'(),:;\[\]]+`)

// unnamed is an error with another text. River still finds out what it is.
type unnamed struct {
	text string
	err  error
}

func (e unnamed) Error() string { return e.text }
func (e unnamed) Unwrap() error { return e.err }
