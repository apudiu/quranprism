-- The texts of the Editions. The module catalog owns them.

-- name: ListTextVersions :many
SELECT sqlc.embed(v), e.slug AS edition_slug, c.name AS created_by_name, d.name AS decided_by_name,
    (SELECT COUNT(*) FROM import_checks i WHERE i.text_version_id = v.id)::BIGINT AS findings,
    (SELECT COUNT(*) FROM import_checks i WHERE i.text_version_id = v.id AND i.answer IS NULL)::BIGINT AS open_findings,
    (SELECT COUNT(*) FROM surah_comparisons c WHERE c.text_version_id = v.id AND c.verdict IS NULL)::BIGINT AS surahs_to_compare,
    COUNT(*) OVER () AS total
FROM text_versions v
JOIN editions e ON e.id = v.edition_id
LEFT JOIN users c ON c.id = v.created_by AND c.deleted_at IS NULL
LEFT JOIN users d ON d.id = v.decided_by AND d.deleted_at IS NULL
WHERE (sqlc.narg(id)::UUID IS NULL OR v.id = sqlc.narg(id))
  AND (sqlc.narg(edition_id)::UUID IS NULL OR v.edition_id = sqlc.narg(edition_id))
  AND (sqlc.narg(state)::TEXT IS NULL OR v.state = sqlc.narg(state))
ORDER BY v.released_at DESC NULLS FIRST, v.created_at DESC, v.id
LIMIT @page_limit OFFSET @page_offset;

-- name: GetTextVersion :one
SELECT * FROM text_versions WHERE id = @id;

-- name: GetSourceOfTextVersion :one
SELECT e.source_id FROM text_versions v JOIN editions e ON e.id = v.edition_id WHERE v.id = @id;

-- name: LockTextVersion :one
-- After the row of its Source, always.
SELECT * FROM text_versions WHERE id = @id FOR UPDATE;

-- name: FindTextFile :many
SELECT * FROM text_versions WHERE edition_id = @edition_id AND file_sha256 = @file_sha256 AND state <> 'refused';

-- name: CreateTextVersion :one
INSERT INTO text_versions (edition_id, file_key, file_bytes, file_sha256, mapping_key, retrieved_on, version, released_at, created_by)
VALUES (@edition_id, @file_key, @file_bytes, @file_sha256, @mapping_key, @retrieved_on, @version, sqlc.narg(released_at), sqlc.narg(created_by))
RETURNING *;

-- name: ListOtherTextVersions :many
-- What the question whether this is the right text is answered with.
SELECT v.id, v.edition_id, e.slug AS edition_slug, v.version, v.rows_sha256, v.passed_at, COALESCE(v.about ->> 'id', '')::TEXT AS publisher_id
FROM text_versions v JOIN editions e ON e.id = v.edition_id
WHERE v.id <> @id AND v.state <> 'refused' AND (v.edition_id = @edition_id OR (@publisher_id::TEXT <> '' AND v.about ->> 'id' = @publisher_id))
ORDER BY v.released_at DESC NULLS LAST, v.created_at DESC;

-- name: GetEarlierRoundAnswer :many
SELECT (i.answer ->> 'answer')::TEXT AS answer
FROM import_checks i JOIN text_versions v ON v.id = i.text_version_id
WHERE v.edition_id = @edition_id AND i.kind = 'round_brackets' AND v.passed_at IS NOT NULL AND v.state <> 'refused'
ORDER BY v.released_at DESC, v.created_at DESC LIMIT 1;

-- name: SetTextRead :one
UPDATE text_versions SET state = @state, version = @version, released_at = sqlc.narg(released_at), format = @format, about = @about, rules = @rules, rows_sha256 = @rows_sha256
WHERE id = @id
RETURNING *;

-- name: SetTextBuilt :one
UPDATE text_versions SET state = 'draft', segment_count = @segment_count, segments_sha256 = @segments_sha256, passed_at = NOW(), checked_at = NOW()
WHERE id = @id
RETURNING *;

-- name: SetTextUnusable :one
UPDATE text_versions SET state = 'refused', reason = @reason, problems = @problems, problem_count = @problem_count, decided_by = NULL, decided_at = NOW()
WHERE id = @id
RETURNING *;

-- name: DecideTextVersion :one
UPDATE text_versions SET state = @state, reason = @reason, decided_by = sqlc.narg(decided_by), decided_at = NOW()
WHERE id = @id
RETURNING *;

-- name: SetTextBuilding :one
UPDATE text_versions SET state = 'building' WHERE id = @id RETURNING *;

-- name: MarkTextChecked :exec
UPDATE text_versions SET checked_at = NOW() WHERE id = @id;

-- name: ListTextsToCheck :many
SELECT id FROM text_versions WHERE state IN ('draft', 'published') ORDER BY state DESC, id;

-- name: ListUnfinishedTexts :many
-- Those whose job may have got lost. One that runs is found by the queue itself.
SELECT id FROM text_versions WHERE state IN ('importing', 'building') ORDER BY created_at;

-- name: GetTextStanding :one
-- What a text needs before it is published (contracts, 1).
SELECT (s.state = 'approved')::BOOLEAN AS source_approved, (NOT t.is_disabled)::BOOLEAN AS translator_enabled, e.state AS edition_state,
    ((e.numbering = 'standard') = (v.mapping_key = ''))::BOOLEAN AS numbering_fits,
    (i.mode = 'demo')::BOOLEAN AS in_demo,
    ((SELECT COUNT(*) FROM surah_comparisons c WHERE c.text_version_id = v.id AND c.verdict = 'same') = (SELECT COUNT(*) FROM surahs))::BOOLEAN AS compared,
    EXISTS (SELECT FROM permissions_for('text_display', e.source_id, e.id, NULL, catalog_today(), text_is_latest(v.id, NULL)))::BOOLEAN AS text_display_covered
FROM text_versions v
JOIN editions e ON e.id = v.edition_id
JOIN sources s ON s.id = e.source_id
JOIN translators t ON t.id = e.translator_id
CROSS JOIN installation i
WHERE v.id = @id;

-- name: IsTextLatest :one
SELECT COALESCE(text_is_latest(@id, sqlc.narg(surah_id)::SMALLINT), FALSE)::BOOLEAN;

-- What a person answers.

-- name: CreateImportChecks :copyfrom
INSERT INTO import_checks (text_version_id, position, kind, pattern, surah_id, ayah_from, ayah_to, details)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: ListImportChecks :many
SELECT sqlc.embed(i), u.name AS answered_by_name, COUNT(*) OVER () AS total
FROM import_checks i
LEFT JOIN users u ON u.id = i.answered_by AND u.deleted_at IS NULL
WHERE i.text_version_id = @text_version_id
  AND (sqlc.narg(id)::UUID IS NULL OR i.id = sqlc.narg(id))
  AND (sqlc.narg(kind)::TEXT IS NULL OR i.kind = sqlc.narg(kind))
  AND (sqlc.narg(pattern)::TEXT IS NULL OR i.pattern = sqlc.narg(pattern))
  AND (sqlc.narg(surah_id)::SMALLINT IS NULL OR i.surah_id = sqlc.narg(surah_id))
  AND (sqlc.narg(is_open)::BOOLEAN IS NULL OR (i.answer IS NULL) = sqlc.narg(is_open))
ORDER BY i.position
LIMIT @page_limit OFFSET @page_offset;

-- name: CountImportChecks :many
SELECT kind, pattern, COUNT(*) AS count, COUNT(*) FILTER (WHERE answer IS NULL) AS open
FROM import_checks WHERE text_version_id = @text_version_id
GROUP BY kind, pattern ORDER BY MIN(position);

-- name: GetImportCheck :one
SELECT * FROM import_checks WHERE id = @id;

-- name: ListAllImportChecks :many
SELECT * FROM import_checks WHERE text_version_id = @text_version_id ORDER BY position;

-- name: AnswerImportChecks :execrows
UPDATE import_checks i SET answer = a.answer::JSONB, reason = @reason, answered_by = sqlc.narg(answered_by), answered_at = NOW()
FROM (SELECT unnest(@ids::UUID[]) AS id, unnest(@answers::TEXT[]) AS answer) a
WHERE i.id = a.id AND i.text_version_id = @text_version_id;

-- Segments.

-- name: CreateSegments :copyfrom
INSERT INTO segments (text_version_id, surah_id, ayah_from, ayah_to, raw, notes_raw, runs, notes, spoken, raw_sha256, spoken_sha256, spoken_without_added_sha256)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);

-- name: ListSegments :many
SELECT * FROM segments WHERE text_version_id = @text_version_id AND (sqlc.narg(surah_id)::SMALLINT IS NULL OR surah_id = sqlc.narg(surah_id))
ORDER BY surah_id, ayah_from;

-- What a person compares with the publisher's own page (S81).

-- name: ListSurahsComparedBefore :many
-- Surahs whose words, as they are read, somebody has compared in another version of the same
-- Edition. One that was refused does not count, unless it was a comparison that ended it: the
-- other Surahs were then judged with the publisher's page at hand.
SELECT DISTINCT ON (c.surah_id) c.surah_id, c.text_version_id, c.compared_with, c.compared_by, c.compared_at
FROM surah_comparisons c
JOIN text_versions o ON o.id = c.text_version_id
WHERE o.edition_id = @edition_id AND o.id <> @id AND c.verdict = 'same' AND c.same_as IS NULL
  AND (o.state <> 'refused' OR EXISTS (SELECT FROM surah_comparisons n WHERE n.text_version_id = o.id AND n.verdict = 'not_same'))
  AND NOT EXISTS (
    SELECT FROM (SELECT * FROM segments g WHERE g.text_version_id = o.id AND g.surah_id = c.surah_id) a
    FULL JOIN (SELECT * FROM segments g WHERE g.text_version_id = @id AND g.surah_id = c.surah_id) b
        USING (surah_id, ayah_from, ayah_to, spoken_sha256, spoken_without_added_sha256)
    WHERE a.text_version_id IS NULL OR b.text_version_id IS NULL)
ORDER BY c.surah_id, c.compared_at DESC;

-- name: CreateSurahComparisons :copyfrom
INSERT INTO surah_comparisons (text_version_id, surah_id, ayahs, verdict, compared_with, compared_by, compared_at, same_as)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: ListSurahComparisons :many
SELECT sqlc.embed(c), u.name AS compared_by_name
FROM surah_comparisons c
LEFT JOIN users u ON u.id = c.compared_by AND u.deleted_at IS NULL
WHERE c.text_version_id = @text_version_id
ORDER BY c.surah_id;

-- name: JudgeSurah :one
UPDATE surah_comparisons SET verdict = @verdict::TEXT, compared_with = @compared_with, compared_by = sqlc.narg(compared_by), compared_at = NOW(), same_as = NULL
WHERE text_version_id = @text_version_id AND surah_id = @surah_id
RETURNING *;

-- Personal data.

-- name: ForgetTextStaff :exec
UPDATE text_versions SET created_by = CASE WHEN created_by = @user_id::UUID THEN NULL ELSE created_by END,
    decided_by = CASE WHEN decided_by = @user_id::UUID THEN NULL ELSE decided_by END
WHERE created_by = @user_id::UUID OR decided_by = @user_id::UUID;

-- name: ForgetWhoAnswered :exec
UPDATE import_checks SET answered_by = NULL WHERE answered_by = @user_id::UUID;

-- name: ForgetWhoCompared :exec
UPDATE surah_comparisons SET compared_by = NULL WHERE compared_by = @user_id::UUID;

-- What a purge of a Source takes.

-- name: DeleteSurahComparisonsOfSource :execrows
DELETE FROM surah_comparisons c USING text_versions v JOIN editions e ON e.id = v.edition_id WHERE v.id = c.text_version_id AND e.source_id = @source_id;

-- name: AllowTextPurge :exec
SELECT set_config('qp.purging', @source_id::UUID::TEXT, TRUE);

-- name: DeleteSegmentsOfSource :execrows
DELETE FROM segments g USING text_versions v JOIN editions e ON e.id = v.edition_id WHERE v.id = g.text_version_id AND e.source_id = @source_id;

-- name: DeleteImportChecksOfSource :execrows
DELETE FROM import_checks i USING text_versions v JOIN editions e ON e.id = v.edition_id WHERE v.id = i.text_version_id AND e.source_id = @source_id;

-- name: DeleteTextVersionsOfSource :execrows
DELETE FROM text_versions v USING editions e WHERE e.id = v.edition_id AND e.source_id = @source_id;

-- name: GetLanguageOfEdition :one
SELECT l.tag, l.name_english FROM editions e JOIN translators t ON t.id = e.translator_id JOIN languages l ON l.id = t.language_id WHERE e.id = @id;
