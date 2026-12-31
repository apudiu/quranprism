-- name: RecordAuditLog :one
INSERT INTO audit_log (actor_user_id, actor_kind, action, subject_type, subject_id, changes)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: ListAuditLog :many
-- Newest first. An empty filter lets everything through. Names are looked up here and never
-- stored in the log, so who was deleted has none any more (PRV-5, PRV-8). First the page and
-- then its names, or every row of the log would be joined to count them.
WITH page AS (
    SELECT a.*, COUNT(*) OVER() AS total
    FROM audit_log a
    WHERE (sqlc.narg('actor_user_id')::UUID IS NULL OR a.actor_user_id = sqlc.narg('actor_user_id'))
      AND (sqlc.narg('subject_type')::TEXT IS NULL OR a.subject_type = sqlc.narg('subject_type'))
      AND (sqlc.narg('subject_id')::UUID   IS NULL OR a.subject_id   = sqlc.narg('subject_id'))
      AND (sqlc.narg('action')::TEXT       IS NULL OR a.action       = sqlc.narg('action'))
    ORDER BY a.created_at DESC, a.id
    LIMIT $1 OFFSET $2
)
SELECT p.id, p.actor_user_id, p.actor_kind, p.action, p.subject_type, p.subject_id, p.changes, p.created_at,
       u.name AS actor_name, COALESCE(u.email::TEXT, '')::TEXT AS actor_email,
       su.name AS subject_user_name, sg.name AS subject_group_name, cg.name AS changes_group_name,
       p.total
FROM page p
LEFT JOIN users  u  ON u.id  = p.actor_user_id AND u.deleted_at IS NULL
LEFT JOIN users  su ON su.id = p.subject_id AND p.subject_type = 'user' AND su.deleted_at IS NULL
LEFT JOIN groups sg ON sg.id = p.subject_id AND p.subject_type = 'group'
LEFT JOIN groups cg ON cg.id::TEXT = p.changes ->> 'group_id'
ORDER BY p.created_at DESC, p.id;

-- name: AllowForgettingInAuditLog :exec
-- Before ForgetInAuditLog, in the same transaction: tells the trigger who it is.
SELECT set_config('qp.erased_person', @user_id::UUID::TEXT, TRUE);

-- name: ForgetInAuditLog :exec
-- PRV-8, S76: the row stays and names nobody, neither who acted nor who was acted on, nor who
-- stands in what was changed. The one change that the trigger lets through.
UPDATE audit_log
SET actor_user_id = NULLIF(actor_user_id, sqlc.arg('user_id')::UUID),
    subject_id    = CASE WHEN subject_type = 'user' THEN NULLIF(subject_id, sqlc.arg('user_id')::UUID) ELSE subject_id END,
    changes       = CASE WHEN subject_type = 'user' AND subject_id = sqlc.arg('user_id')::UUID
                         THEN audit_changes_of_nobody(changes)
                         ELSE replace(changes::TEXT, sqlc.arg('user_id')::UUID::TEXT, '00000000-0000-0000-0000-000000000000')::JSONB END
WHERE actor_user_id = sqlc.arg('user_id')::UUID
   OR (subject_type = 'user' AND subject_id = sqlc.arg('user_id')::UUID)
   OR changes::TEXT LIKE '%' || sqlc.arg('user_id')::UUID::TEXT || '%';
