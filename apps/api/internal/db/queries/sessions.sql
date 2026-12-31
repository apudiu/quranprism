-- Whoever changes the sessions of a user holds the lock on the user's row (LockUser).
-- Otherwise a refresh that runs beside "end all sessions" adds one that survives it.

-- name: CreateRefreshSession :exec
INSERT INTO refresh_sessions (user_id, family_id, token_hash, user_agent, expires_at)
VALUES ($1, $2, $3, $4, $5);

-- name: GetRefreshSession :one
-- reused: the token was exchanged longer ago than an answer can be lost on its way. Within
-- that time a second use is a repeated request, or two tabs that asked at once.
SELECT id, user_id, family_id,
       (revoked_at IS NOT NULL OR expires_at <= clock_timestamp())::BOOLEAN AS ended,
       COALESCE(rotated_at < clock_timestamp() - INTERVAL '30 seconds', FALSE)::BOOLEAN AS reused
FROM refresh_sessions
WHERE token_hash = $1;

-- name: RotateRefreshSession :exec
UPDATE refresh_sessions
SET rotated_at = clock_timestamp()
WHERE id = $1 AND rotated_at IS NULL;

-- name: RevokeSessionFamily :exec
UPDATE refresh_sessions
SET revoked_at = NOW()
WHERE family_id = $1 AND revoked_at IS NULL;

-- name: RevokeAllRefreshSessionsForUser :exec
UPDATE refresh_sessions
SET revoked_at = NOW()
WHERE user_id = $1 AND revoked_at IS NULL;

-- name: RevokeOtherSessionFamilies :exec
UPDATE refresh_sessions
SET revoked_at = NOW()
WHERE user_id = $1 AND family_id <> $2 AND revoked_at IS NULL;

-- name: DeleteExpiredRefreshSessions :execrows
DELETE FROM refresh_sessions WHERE id IN (
    SELECT id FROM refresh_sessions WHERE expires_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: DeleteRevokedRefreshSessions :execrows
DELETE FROM refresh_sessions WHERE id IN (
    SELECT id FROM refresh_sessions WHERE revoked_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: ListSessionsOfUser :many
-- One line for each sign-in, for the export (PRV-2). Never a hash.
SELECT COALESCE(MAX(user_agent), '')::TEXT AS user_agent, MIN(created_at)::TIMESTAMPTZ AS signed_in_at,
       MAX(created_at)::TIMESTAMPTZ AS last_used_at
FROM refresh_sessions
WHERE user_id = $1
GROUP BY family_id
ORDER BY MIN(created_at);

-- name: DeleteSessionsOfUser :exec
DELETE FROM refresh_sessions WHERE user_id = $1;
