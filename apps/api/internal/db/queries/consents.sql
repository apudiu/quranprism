-- name: RecordConsents :exec
INSERT INTO consents (user_id, kind, version)
SELECT sqlc.arg('user_id')::UUID, unnest(sqlc.arg('kinds')::TEXT[]), sqlc.arg('version')::TEXT;
