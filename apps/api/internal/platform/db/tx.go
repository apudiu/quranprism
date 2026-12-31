package db

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	sqlcdb "github.com/apudiu/quranprism/api/internal/db/sqlc"
)

// Tx is one transaction: the queries, and the transaction itself for what is no query of
// ours, such as River's InsertTx.
type Tx struct {
	*sqlcdb.Queries
	Pgx pgx.Tx
}

// InTx runs fn in one transaction: committed when fn returns nil, else taken back. A caller
// that needs nothing but the queries may ask for them alone.
func InTx[T Tx | *sqlcdb.Queries](ctx context.Context, pool *pgxpool.Pool, fn func(T) error) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("db: begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }() // does nothing after a commit

	var given T
	switch g := any(&given).(type) {
	case *Tx:
		*g = Tx{Queries: sqlcdb.New(tx), Pgx: tx}
	case **sqlcdb.Queries:
		*g = sqlcdb.New(tx)
	}
	if err := fn(given); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("db: commit: %w", err)
	}
	return nil
}

// Snapshot runs queries that all see the database as it was at one moment, and can change
// nothing. It holds nobody up, however long it takes.
func Snapshot(ctx context.Context, pool *pgxpool.Pool, fn func(*sqlcdb.Queries) error) error {
	return pgx.BeginTxFunc(ctx, pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly},
		func(tx pgx.Tx) error { return fn(sqlcdb.New(tx)) })
}

// IsNoRows says that a query for one row found none.
func IsNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// IsUniqueViolation says that a write broke the named unique constraint.
func IsUniqueViolation(err error, constraint string) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == "23505" && pgErr.ConstraintName == constraint
}

// BrokenConstraint names the constraint that a write broke, or is empty when it was none.
func BrokenConstraint(err error) string {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	if !ok || !strings.HasPrefix(pgErr.Code, "23") {
		return ""
	}
	return pgErr.ConstraintName
}

// Again runs a transaction once more when PostgreSQL has ended it because two were waiting for
// each other. fn has to stand that: nothing in it reaches outside of the database.
func Again(ctx context.Context, fn func() error) error {
	const tries = 5
	var err error
	for try := range tries {
		if err = fn(); !deadlocked(err) || ctx.Err() != nil {
			return err
		}
		// Not at once, or the same two could meet again.
		time.Sleep(time.Duration(try+1) * 20 * time.Millisecond)
	}
	return err
}

func deadlocked(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == "40P01"
}
