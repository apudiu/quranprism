-- name: SetInstallation :exec
INSERT INTO installation (mode) VALUES (@mode) ON CONFLICT DO NOTHING;

-- name: GetInstallation :one
SELECT * FROM installation;

-- name: HasInstallation :one
-- A database without any table has none, and neither has one of before.
SELECT (to_regclass('installation') IS NOT NULL)::BOOLEAN;

-- Languages.

-- name: ListLanguages :many
SELECT sqlc.embed(l), COUNT(*) OVER () AS total
FROM languages l
WHERE (sqlc.narg(is_disabled)::BOOLEAN IS NULL OR l.is_disabled = sqlc.narg(is_disabled))
  AND (sqlc.narg(search)::TEXT IS NULL OR strpos(lower(l.tag || ' ' || l.name_english || ' ' || l.name_native), lower(sqlc.narg(search))) > 0)
ORDER BY l.name_english, l.id
LIMIT @page_limit OFFSET @page_offset;

-- name: CreateLanguage :one
INSERT INTO languages (tag, name_native, name_english, direction)
VALUES (@tag, @name_native, @name_english, @direction)
RETURNING *;

-- name: LockLanguage :one
SELECT * FROM languages WHERE id = @id FOR UPDATE;

-- name: UpdateLanguage :one
UPDATE languages SET name_native = @name_native, name_english = @name_english, direction = @direction,
    is_disabled = @is_disabled, updated_at = NOW()
WHERE id = @id
RETURNING *;

-- Sources.

-- name: ListSources :many
SELECT sqlc.embed(s), u.name AS decided_by_name, COUNT(*) OVER () AS total
FROM sources s
LEFT JOIN users u ON u.id = s.decided_by AND u.deleted_at IS NULL
WHERE (sqlc.narg(id)::UUID IS NULL OR s.id = sqlc.narg(id))
  AND (sqlc.narg(state)::TEXT IS NULL OR s.state = sqlc.narg(state))
  AND (sqlc.narg(search)::TEXT IS NULL OR strpos(lower(s.slug || ' ' || s.name), lower(sqlc.narg(search))) > 0)
ORDER BY s.name, s.id
LIMIT @page_limit OFFSET @page_offset;

-- name: CreateSource :one
INSERT INTO sources (slug, name, kind, url, description)
VALUES (@slug, @name, @kind, @url, @description)
RETURNING *;

-- name: LockSource :one
-- First of all locks here: whatever hangs on a Source is written while its row is held.
SELECT * FROM sources WHERE id = @id FOR UPDATE;

-- name: GetSourceBySlug :one
SELECT * FROM sources WHERE slug = @slug;

-- name: UpdateSource :one
UPDATE sources SET name = @name, kind = @kind, url = @url, description = @description, updated_at = NOW()
WHERE id = @id
RETURNING *;

-- name: DecideSource :one
UPDATE sources SET state = @state, criteria = @criteria, reason = @reason, decided_by = sqlc.narg(decided_by), decided_at = NOW(), updated_at = NOW()
WHERE id = @id
RETURNING *;

-- Permission records.

-- name: ListPermissionRecords :many
SELECT sqlc.embed(p), s.slug AS source_slug, c.name AS created_by_name, w.name AS withdrawn_by_name, COUNT(*) OVER () AS total
FROM permission_record_list p
JOIN sources s ON s.id = p.source_id
LEFT JOIN users c ON c.id = p.created_by AND c.deleted_at IS NULL
LEFT JOIN users w ON w.id = p.withdrawn_by AND w.deleted_at IS NULL
WHERE (sqlc.narg(id)::UUID IS NULL OR p.id = sqlc.narg(id))
  AND (sqlc.narg(source_id)::UUID IS NULL OR p.source_id = sqlc.narg(source_id))
  -- Those that allow something for the Edition, also by being for its whole Source.
  AND (sqlc.narg(edition_id)::UUID IS NULL OR sqlc.narg(edition_id) = ANY (p.edition_ids)
    OR (p.whole_source AND EXISTS (SELECT FROM editions e WHERE e.id = sqlc.narg(edition_id) AND e.source_id = p.source_id)))
  AND (sqlc.narg(reciter_id)::UUID IS NULL OR sqlc.narg(reciter_id) = ANY (p.reciter_ids)
    OR (p.whole_source AND EXISTS (SELECT FROM reciters r WHERE r.id = sqlc.narg(reciter_id) AND r.source_id = p.source_id)))
  AND (sqlc.narg(status)::TEXT IS NULL OR p.status = sqlc.narg(status))
  AND (sqlc.narg(ending_within)::INTEGER IS NULL
    OR p.days_left <= sqlc.narg(ending_within))
ORDER BY p.valid_until NULLS LAST, p.created_at DESC, p.id
LIMIT @page_limit OFFSET @page_offset;

-- name: CreatePermissionRecord :one
INSERT INTO permission_records (source_id, follows_id, uses, whole_source, worldwide, countries, valid_from, valid_until, credit,
    update_duties, only_while_text_is_latest, document_key, document_name, document_type, document_bytes, document_sha256, created_by)
VALUES (@source_id, sqlc.narg(follows_id), @uses, @whole_source, @worldwide, @countries, @valid_from, sqlc.narg(valid_until), @credit,
    @update_duties, @only_while_text_is_latest, @document_key, @document_name, @document_type, @document_bytes, @document_sha256, sqlc.narg(created_by))
RETURNING *;

-- name: AddEditionsToScope :exec
INSERT INTO permission_scope (record_id, source_id, edition_id)
SELECT @record_id, @source_id, e FROM unnest(@edition_ids::UUID[]) e;

-- name: AddRecitersToScope :exec
INSERT INTO permission_scope (record_id, source_id, reciter_id)
SELECT @record_id, @source_id, r FROM unnest(@reciter_ids::UUID[]) r;

-- name: GetPermissionRecord :one
SELECT * FROM permission_records WHERE id = @id;

-- name: WithdrawPermissionRecord :one
UPDATE permission_records SET withdrawn_at = NOW(), withdrawn_reason = @reason, withdrawn_by = sqlc.narg(withdrawn_by)
WHERE id = @id AND withdrawn_at IS NULL
RETURNING *;

-- name: LockPermissionNotice :exec
SELECT pg_advisory_xact_lock(hashtext('catalog:permission_notice'));

-- name: WasNoticedToday :one
SELECT EXISTS (SELECT FROM audit_log WHERE action = @action AND (created_at AT TIME ZONE 'UTC')::DATE = catalog_today())::BOOLEAN;

-- Translators.

-- name: ListTranslators :many
SELECT sqlc.embed(t), l.tag AS language, COUNT(*) OVER () AS total
FROM translators t
JOIN languages l ON l.id = t.language_id
WHERE (sqlc.narg(id)::UUID IS NULL OR t.id = sqlc.narg(id))
  AND (sqlc.narg(language)::TEXT IS NULL OR l.tag = sqlc.narg(language))
  AND (sqlc.narg(is_disabled)::BOOLEAN IS NULL OR t.is_disabled = sqlc.narg(is_disabled))
  AND (sqlc.narg(search)::TEXT IS NULL OR strpos(lower(t.name), lower(sqlc.narg(search))) > 0)
ORDER BY t.name, t.id
LIMIT @page_limit OFFSET @page_offset;

-- name: CreateTranslator :one
INSERT INTO translators (language_id, name, bio) VALUES (@language_id, @name, @bio) RETURNING *;

-- name: LockTranslator :one
SELECT * FROM translators WHERE id = @id FOR UPDATE;

-- name: UpdateTranslator :one
UPDATE translators SET name = @name, bio = @bio, is_disabled = @is_disabled, updated_at = NOW() WHERE id = @id RETURNING *;

-- Editions.

-- name: ListEditions :many
SELECT sqlc.embed(e), t.name AS translator_name, l.tag AS language, s.slug AS source_slug, s.name AS source_name, COUNT(*) OVER () AS total
FROM editions e
JOIN translators t ON t.id = e.translator_id
JOIN languages l ON l.id = t.language_id
JOIN sources s ON s.id = e.source_id
WHERE (sqlc.narg(id)::UUID IS NULL OR e.id = sqlc.narg(id))
  AND (sqlc.narg(translator_id)::UUID IS NULL OR e.translator_id = sqlc.narg(translator_id))
  AND (sqlc.narg(source_id)::UUID IS NULL OR e.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(language)::TEXT IS NULL OR l.tag = sqlc.narg(language))
  AND (sqlc.narg(state)::TEXT IS NULL OR e.state = sqlc.narg(state))
  AND (sqlc.narg(search)::TEXT IS NULL OR strpos(lower(e.slug || ' ' || e.title || ' ' || t.name), lower(sqlc.narg(search))) > 0)
ORDER BY e.title, e.id
LIMIT @page_limit OFFSET @page_offset;

-- name: CreateEdition :one
INSERT INTO editions (slug, translator_id, source_id, title, year, edition, isbn, reviser, numbering)
VALUES (@slug, @translator_id, @source_id, @title, sqlc.narg(year), @edition, @isbn, @reviser, @numbering)
RETURNING *;

-- name: GetEdition :one
SELECT * FROM editions WHERE id = @id;

-- name: LockEdition :one
SELECT * FROM editions WHERE id = @id FOR UPDATE;

-- name: UpdateEdition :one
UPDATE editions SET title = @title, year = sqlc.narg(year), edition = @edition, isbn = @isbn, reviser = @reviser,
    numbering = @numbering, state = @state, updated_at = NOW()
WHERE id = @id
RETURNING *;

-- name: GetEditionStanding :one
-- What an Edition needs before it is published. Whether its text is the latest is asked anew
-- for each Surah that is offered, and whether there is still one that is published.
SELECT (s.state = 'approved')::BOOLEAN AS source_approved, (NOT t.is_disabled)::BOOLEAN AS translator_enabled,
    EXISTS (SELECT FROM permissions_for('text_display', e.source_id, e.id, NULL, catalog_today(), TRUE))::BOOLEAN AS text_display_covered,
    EXISTS (SELECT FROM text_versions v WHERE v.edition_id = e.id AND v.state = 'published')::BOOLEAN AS has_text
FROM editions e
JOIN sources s ON s.id = e.source_id
JOIN translators t ON t.id = e.translator_id
WHERE e.id = @id;

-- Country blocks.

-- name: ListCountryBlocks :many
SELECT sqlc.embed(b), u.name AS created_by_name, COUNT(*) OVER () AS total
FROM country_blocks b
LEFT JOIN users u ON u.id = b.created_by AND u.deleted_at IS NULL
WHERE (sqlc.narg(id)::UUID IS NULL OR b.id = sqlc.narg(id))
  AND (sqlc.narg(source_id)::UUID IS NULL OR b.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(edition_id)::UUID IS NULL OR b.edition_id = sqlc.narg(edition_id))
  AND (sqlc.narg(reciter_id)::UUID IS NULL OR b.reciter_id = sqlc.narg(reciter_id))
  AND (sqlc.narg(country)::TEXT IS NULL OR b.country = sqlc.narg(country))
ORDER BY b.country, b.id
LIMIT @page_limit OFFSET @page_offset;

-- name: CreateCountryBlock :one
INSERT INTO country_blocks (source_id, edition_id, reciter_id, country, reason, created_by)
VALUES (sqlc.narg(source_id), sqlc.narg(edition_id), sqlc.narg(reciter_id), @country, @reason, sqlc.narg(created_by))
RETURNING *;

-- name: DeleteCountryBlock :one
DELETE FROM country_blocks WHERE id = @id RETURNING *;

-- Purging a Source.

-- name: ListEditionIDsOfSource :many
SELECT id FROM editions WHERE source_id = @source_id ORDER BY id;

-- name: DisableEditionsOfSource :execrows
UPDATE editions SET state = 'disabled', updated_at = NOW() WHERE source_id = @source_id AND state <> 'disabled';

-- name: WithdrawRecordsOfSource :execrows
UPDATE permission_records SET withdrawn_at = NOW(), withdrawn_reason = 'the Source was purged'
WHERE source_id = @source_id AND withdrawn_at IS NULL;

-- name: AskForSourcePurge :one
UPDATE sources SET purge_asked_at = NOW(), updated_at = NOW() WHERE id = @id RETURNING *;

-- name: FinishSourcePurge :one
UPDATE sources SET purged_at = NOW(), updated_at = NOW() WHERE id = @id AND purge_asked_at IS NOT NULL AND purged_at IS NULL RETURNING *;

-- name: ListUnfinishedPurges :many
SELECT id FROM sources WHERE purge_asked_at IS NOT NULL AND purged_at IS NULL ORDER BY purge_asked_at;

-- name: GetSource :one
SELECT * FROM sources WHERE id = @id;

-- name: ForgetSourceDecider :exec
UPDATE sources SET decided_by = NULL WHERE decided_by = $1::UUID;

-- name: ForgetPermissionStaff :exec
UPDATE permission_records
SET created_by = NULLIF(created_by, sqlc.arg('user_id')::UUID), withdrawn_by = NULLIF(withdrawn_by, sqlc.arg('user_id')::UUID)
WHERE created_by = sqlc.arg('user_id')::UUID OR withdrawn_by = sqlc.arg('user_id')::UUID;

-- name: ForgetBlockCreator :exec
UPDATE country_blocks SET created_by = NULL WHERE created_by = $1::UUID;
