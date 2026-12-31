-- name: StartEmailChange :exec
-- A new wish replaces the one before, and its links stop working. Without a hash for the old
-- address, that side counts as confirmed.
INSERT INTO email_changes (user_id, new_email, old_token_hash, new_token_hash, expires_at)
VALUES ($1, $2, sqlc.narg('old_token_hash')::TEXT, sqlc.arg('new_token_hash')::TEXT, $3)
ON CONFLICT (user_id) DO UPDATE
SET new_email      = EXCLUDED.new_email,
    old_token_hash = EXCLUDED.old_token_hash,
    new_token_hash = EXCLUDED.new_token_hash,
    expires_at     = EXCLUDED.expires_at,
    created_at     = NOW();

-- name: GetUserOfEmailChange :one
SELECT user_id FROM email_changes
WHERE old_token_hash = sqlc.arg('token_hash')::TEXT OR new_token_hash = sqlc.arg('token_hash')::TEXT;

-- name: ConfirmEmailChange :one
-- Takes the link of one side. complete: the other side had confirmed before.
UPDATE email_changes
SET old_token_hash = NULLIF(old_token_hash, sqlc.arg('token_hash')::TEXT),
    new_token_hash = NULLIF(new_token_hash, sqlc.arg('token_hash')::TEXT)
WHERE (old_token_hash = sqlc.arg('token_hash')::TEXT OR new_token_hash = sqlc.arg('token_hash')::TEXT)
  AND expires_at > NOW()
RETURNING user_id, new_email, (old_token_hash IS NULL AND new_token_hash IS NULL)::BOOLEAN AS complete;

-- name: GetPendingEmailChange :one
SELECT new_email FROM email_changes WHERE user_id = $1 AND expires_at > NOW();

-- name: DeleteEmailChange :exec
DELETE FROM email_changes WHERE user_id = $1;
