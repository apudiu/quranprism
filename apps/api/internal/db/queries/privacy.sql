-- Times come from the caller, for whom a test can set the clock (privacy.Clock).

-- name: DatabaseTime :one
SELECT clock_timestamp()::TIMESTAMPTZ AS now;

-- name: CreateDataExport :one
INSERT INTO data_exports (user_id, requested_at) VALUES (@user_id, @requested_at) RETURNING *;

-- name: ListDataExportsOfUser :many
SELECT * FROM data_exports WHERE user_id = @user_id ORDER BY requested_at DESC, id;

-- name: GetDataExport :one
SELECT * FROM data_exports WHERE id = @id;

-- name: FinishDataExport :execrows
-- No row: somebody else was first, or it was given up.
UPDATE data_exports
SET state = 'ready', object_key = @object_key::TEXT, bytes = @bytes::BIGINT, ready_at = @ready_at::TIMESTAMPTZ, expires_at = @expires_at::TIMESTAMPTZ
WHERE id = @id AND state = 'preparing';

-- name: FailDataExport :one
UPDATE data_exports SET state = 'failed' WHERE id = @id AND state = 'preparing' RETURNING user_id;

-- name: EndOtherDataExports :many
-- Only the newest copy is kept.
UPDATE data_exports SET expires_at = @now::TIMESTAMPTZ
WHERE user_id = @user_id AND state = 'ready' AND id <> @keep AND expires_at > @now::TIMESTAMPTZ
RETURNING id;

-- name: DataExportIsGone :exec
-- Only after its file is gone from the store.
UPDATE data_exports SET state = 'expired', object_key = NULL WHERE id = @id AND state = 'ready';

-- name: ListEndedDataExports :many
SELECT id FROM data_exports WHERE state = 'ready' AND expires_at <= @now::TIMESTAMPTZ ORDER BY id;

-- name: ListStuckDataExports :many
SELECT id FROM data_exports WHERE state = 'preparing' AND requested_at < @before::TIMESTAMPTZ ORDER BY id;

-- name: IsFileOfDataExport :one
SELECT EXISTS (SELECT FROM data_exports WHERE state = 'ready' AND object_key = @object_key::TEXT)::BOOLEAN AS wanted;

-- name: DeleteOldDataExports :execrows
DELETE FROM data_exports WHERE id IN (
    SELECT id FROM data_exports WHERE state IN ('failed', 'expired') AND requested_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: DeleteDataExportsOfUser :exec
DELETE FROM data_exports WHERE user_id = @user_id;

-- name: ListPeopleToErase :many
-- Whoever asked first comes first. The last one that was seen is given, so that somebody who
-- cannot be erased holds nobody up.
SELECT id, deletion_requested_at::TIMESTAMPTZ AS asked_at FROM users
WHERE deletion_requested_at <= @asked_by::TIMESTAMPTZ
  AND (deletion_requested_at, id) > (@after_time::TIMESTAMPTZ, @after_id::UUID)
ORDER BY deletion_requested_at, id
LIMIT @at_most;

-- name: CreateErasure :one
INSERT INTO erasures (user_id, email, ui_language, export_ids, erased_at)
VALUES (@user_id, @email, @ui_language, @export_ids, @erased_at)
RETURNING id;

-- name: GetErasure :one
SELECT * FROM erasures WHERE id = @id;

-- name: ListErasures :many
SELECT id, erased_at FROM erasures ORDER BY erased_at, id;

-- name: DeleteErasure :exec
DELETE FROM erasures WHERE id = @id;
