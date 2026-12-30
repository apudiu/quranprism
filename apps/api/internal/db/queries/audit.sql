-- name: RecordAuditLog :one
INSERT INTO audit_log (actor_user_id, actor_kind, action, subject_type, subject_id, changes)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: ListAuditLog :many
-- Newest first. An empty filter lets everything through. Who was deleted has no name any
-- more (PRV-8).
SELECT a.id, a.actor_user_id, a.actor_kind, a.action, a.subject_type, a.subject_id, a.changes, a.created_at,
       u.name AS actor_name, COALESCE(u.email::TEXT, '')::TEXT AS actor_email,
       COUNT(*) OVER() AS total
FROM audit_log a
LEFT JOIN users u ON u.id = a.actor_user_id AND u.deleted_at IS NULL
WHERE (sqlc.narg('actor_user_id')::UUID IS NULL OR a.actor_user_id = sqlc.narg('actor_user_id'))
  AND (sqlc.narg('subject_type')::TEXT IS NULL OR a.subject_type = sqlc.narg('subject_type'))
  AND (sqlc.narg('subject_id')::UUID   IS NULL OR a.subject_id   = sqlc.narg('subject_id'))
  AND (sqlc.narg('action')::TEXT       IS NULL OR a.action       = sqlc.narg('action'))
ORDER BY a.created_at DESC, a.id
LIMIT $1 OFFSET $2;
