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
-- It belongs to whoever has the address, or else to whoever had it at the last attempt that is
-- still there: no list of former addresses is kept only for this (PRV-15). Whoever is being
-- erased this moment is skipped: a sign-in waits for that later, when it has the password.
INSERT INTO login_attempts (email, succeeded, created_at, user_id)
VALUES (@email, @succeeded, clock_timestamp(), COALESCE(
    (SELECT u.id FROM users u WHERE u.email = @email FOR KEY SHARE SKIP LOCKED),
    (SELECT u.id FROM login_attempts a JOIN users u ON u.id = a.user_id WHERE a.email = @email ORDER BY a.created_at DESC LIMIT 1 FOR KEY SHARE OF u SKIP LOCKED)))
RETURNING id;

-- name: MarkLoginAttemptSucceeded :exec
UPDATE login_attempts SET succeeded = TRUE WHERE id = $1;

-- name: DeleteOldLoginAttempts :execrows
DELETE FROM login_attempts WHERE id IN (
    SELECT id FROM login_attempts WHERE created_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: ListLoginAttemptsOfUser :many
-- Also those under an address that they had before, and from before they had the one of now.
SELECT a.email, a.succeeded, a.created_at
FROM login_attempts a
JOIN users u ON u.id = a.user_id OR a.user_id IS NULL AND u.email = a.email
WHERE u.id = $1
ORDER BY a.created_at;

-- name: DeleteLoginAttemptsOfUser :exec
-- Only as long as the row of the user is there.
DELETE FROM login_attempts a USING users u
WHERE u.id = $1 AND (a.user_id = u.id OR a.user_id IS NULL AND a.email = u.email);

-- name: DeleteLoginAttemptsOfNobody :exec
-- An attempt that began while its account was being erased. When somebody has the address again,
-- the attempts are theirs.
DELETE FROM login_attempts a WHERE a.email = @email AND a.user_id IS NULL AND NOT EXISTS (SELECT FROM users u WHERE u.email = a.email);

-- name: ListAddressesOfUser :many
-- The one of now, those from before, and one that is waiting for its links; none that is
-- somebody else's by now.
SELECT x.email::TEXT AS email FROM (
    SELECT me.email FROM users me WHERE me.id = @user_id
    UNION SELECT a.email FROM login_attempts a WHERE a.user_id = @user_id
    UNION SELECT c.new_email FROM email_changes c WHERE c.user_id = @user_id) x
WHERE NOT EXISTS (SELECT FROM users u WHERE u.email = x.email AND u.id <> @user_id);
