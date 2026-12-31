package queue

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Forget deletes every job that names one of the ids or the address, which may be empty: in its
// arguments, or in what it failed with. River keeps jobs that are over for days, and those that
// wait for weeks. One that runs cannot be deleted. It says how many are still there, and the
// caller comes back until there are none.
func Forget(ctx context.Context, tx pgx.Tx, ids []uuid.UUID, address string) (left int, err error) {
	texts := make([]string, len(ids))
	for i, id := range ids {
		texts[i] = id.String()
	}
	whole := texts
	if address != "" {
		whole = append(slices.Clone(texts), strings.ToLower(address))
	}
	// The address has to be the whole of a value: "b@x.test" also stands in "ab@x.test".
	const named = `(EXISTS (SELECT 1 FROM jsonb_path_query(args, 'strict $.**') v
			WHERE jsonb_typeof(v) = 'string' AND lower(v #>> '{}') = ANY ($1::TEXT[]))
		OR errors::TEXT LIKE ANY (SELECT '%' || t || '%' FROM unnest($2::TEXT[]) t))`
	if _, err := tx.Exec(ctx, `DELETE FROM river_job WHERE state <> 'running' AND `+named, whole, texts); err != nil {
		return 0, fmt.Errorf("queue: forget: %w", err)
	}
	// Not only those that run: one may have ended since the line above.
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM river_job WHERE `+named, whole, texts).Scan(&left); err != nil {
		return 0, fmt.Errorf("queue: count what is left: %w", err)
	}
	return left, nil
}
