-- name: RecordConsents :exec
INSERT INTO consents (user_id, kind, version)
SELECT sqlc.arg('user_id')::UUID, unnest(sqlc.arg('kinds')::TEXT[]), sqlc.arg('version')::TEXT;

-- name: ListConsentsOfUser :many
SELECT kind, version, given_at FROM consents WHERE user_id = $1 ORDER BY given_at, kind;

-- name: DeleteConsentsOfUser :exec
DELETE FROM consents WHERE user_id = $1;
