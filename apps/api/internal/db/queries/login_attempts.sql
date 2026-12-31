-- name: LockLoginAttempts :exec
-- One attempt per address at a time is counted, so that guesses sent together do not all
-- see the count from before them.
SELECT pg_advisory_xact_lock(hashtextextended('login:' || sqlc.arg('email')::TEXT, 0));

-- name: LastLoginAttempts :many
-- Newest first, with their age in seconds by the clock of the database.
SELECT succeeded,
       EXTRACT(EPOCH FROM clock_timestamp() - created_at)::FLOAT8 AS age
FROM login_attempts
WHERE email = $1
ORDER BY created_at DESC
LIMIT $2;

-- name: RecordLoginAttempt :one
INSERT INTO login_attempts (email, succeeded, created_at)
VALUES ($1, $2, clock_timestamp())
RETURNING id;

-- name: MarkLoginAttemptSucceeded :exec
UPDATE login_attempts SET succeeded = TRUE WHERE id = $1;

-- name: DeleteOldLoginAttempts :exec
-- Keeps the table from growing without end. Safe to run at any time.
DELETE FROM login_attempts WHERE created_at < NOW() - INTERVAL '30 days';

-- name: ListLoginAttemptsOfUser :many
SELECT a.succeeded, a.created_at
FROM login_attempts a
JOIN users u ON u.email = a.email
WHERE u.id = $1
ORDER BY a.created_at;

-- name: DeleteLoginAttemptsOfUser :exec
-- They are kept by address, so this works only as long as the row of the user is there.
DELETE FROM login_attempts WHERE email = (SELECT u.email FROM users u WHERE u.id = $1);
