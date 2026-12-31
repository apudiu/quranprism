-- name: CreateUser :one
INSERT INTO users (email, name, password_hash, ui_language)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: LockUser :one
-- Until the end of the transaction nobody else changes this user or their sessions.
SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE;

-- name: LockPeople :many
-- For who writes rows that refer to them: nobody of these is erased before the transaction ends.
-- Somebody who is gone does not come back, and one who is just being erased is waited for.
SELECT id FROM users WHERE id = ANY (sqlc.arg('ids')::UUID[]) AND deleted_at IS NULL ORDER BY id FOR KEY SHARE;

-- name: LockUserToErase :one
-- Stronger than LockUser: it also waits for LockPeople and for rows being written that refer to
-- this one, and lets no new ones begin.
SELECT * FROM users WHERE id = $1 FOR UPDATE;

-- name: SayWhoIsErased :exec
-- For the rest of the transaction. The triggers of tables that never change let the one change
-- through that an erasing needs, and only then.
SELECT set_config('qp.erased_person', @user_id::UUID::TEXT, TRUE);

-- name: GetUserByID :one
SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL;

-- name: GetAccountState :one
SELECT (email_verified_at IS NOT NULL)::BOOLEAN AS verified, is_disabled, (deletion_requested_at IS NOT NULL)::BOOLEAN AS is_leaving
FROM users
WHERE id = $1 AND deleted_at IS NULL;

-- name: UpdateUserProfile :one
UPDATE users
SET name        = COALESCE(sqlc.narg('name'), name),
    avatar_url  = NULLIF(COALESCE(sqlc.narg('avatar_url'), avatar_url), ''), -- '' removes it
    ui_language = COALESCE(sqlc.narg('ui_language'), ui_language),
    updated_at  = NOW()
WHERE id = sqlc.arg('id') AND deleted_at IS NULL
RETURNING *;

-- name: UpdateUserPassword :exec
UPDATE users
SET password_hash = $2,
    updated_at    = NOW()
WHERE id = $1 AND deleted_at IS NULL;

-- name: ChangeUserEmail :exec
-- The new address was confirmed on the way here (ACC-10).
UPDATE users
SET email             = $2,
    email_verified_at = NOW(),
    updated_at        = NOW()
WHERE id = $1 AND deleted_at IS NULL;

-- name: MarkUserEmailVerified :exec
UPDATE users
SET email_verified_at = COALESCE(email_verified_at, NOW()),
    updated_at        = NOW()
WHERE id = $1 AND deleted_at IS NULL;

-- name: StartUserDeletionGrace :exec
UPDATE users
SET deletion_requested_at = @asked_at::TIMESTAMPTZ,
    updated_at            = NOW()
WHERE id = @id AND deleted_at IS NULL;

-- name: CancelUserDeletionGrace :exec
UPDATE users
SET deletion_requested_at = NULL,
    updated_at            = NOW()
WHERE id = $1 AND deleted_at IS NULL;

-- name: SetUserDisabled :exec
UPDATE users
SET is_disabled = $2,
    updated_at  = NOW()
WHERE id = $1 AND deleted_at IS NULL;

-- name: ListUsers :many
-- Admin user-listing. Optional case-insensitive substring filter on
-- email, and on being in a group; nil = no filter. Excludes soft-deleted users.
SELECT id, email, name, email_verified_at, is_disabled, created_at,
       COUNT(*) OVER() AS total
FROM users
WHERE deleted_at IS NULL
  AND (sqlc.narg('email_like')::TEXT IS NULL
       OR email ILIKE '%' || sqlc.narg('email_like')::TEXT || '%')
  AND (sqlc.narg('group_id')::UUID IS NULL
       OR EXISTS (SELECT 1 FROM group_user gu
                  WHERE gu.user_id = users.id AND gu.group_id = sqlc.narg('group_id')))
ORDER BY email
LIMIT $1 OFFSET $2;

-- name: EraseUser :exec
-- PRV-5. The row goes as a whole: nothing in v1 needs it as a tombstone.
DELETE FROM users WHERE id = $1;
