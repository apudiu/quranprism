-- Using a token is one statement, so that it works once even when it is sent twice at once.

-- name: CreateEmailVerificationToken :exec
INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
VALUES ($1, $2, $3);

-- name: ConsumeEmailVerificationToken :one
UPDATE email_verification_tokens
SET used_at = NOW()
WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
RETURNING user_id;

-- name: DeleteEmailVerificationTokens :exec
DELETE FROM email_verification_tokens WHERE user_id = $1;

-- name: DeleteExpiredEmailVerificationTokens :execrows
DELETE FROM email_verification_tokens WHERE id IN (
    SELECT id FROM email_verification_tokens WHERE expires_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: CreatePasswordResetToken :exec
INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
VALUES ($1, $2, $3);

-- name: GetUserOfPasswordResetToken :one
SELECT user_id FROM password_reset_tokens
WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW();

-- name: ConsumePasswordResetToken :one
UPDATE password_reset_tokens
SET used_at = NOW()
WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
RETURNING user_id;

-- name: DeletePasswordResetTokens :exec
DELETE FROM password_reset_tokens WHERE user_id = $1;

-- name: DeleteExpiredPasswordResetTokens :execrows
DELETE FROM password_reset_tokens WHERE id IN (
    SELECT id FROM password_reset_tokens WHERE expires_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);
