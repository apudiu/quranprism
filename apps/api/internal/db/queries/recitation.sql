-- The voices and their files. The module recitation owns them.

-- name: ListReciters :many
SELECT sqlc.embed(r), l.tag AS language, s.slug AS source_slug, s.name AS source_name, e.title AS edition_title,
    EXISTS (SELECT FROM voice_confirmations v WHERE v.reciter_id = r.id AND v.withdrawn_at IS NULL)::BOOLEAN AS is_confirmed,
    COUNT(*) OVER () AS total
FROM reciters r
JOIN languages l ON l.id = r.language_id
JOIN sources s ON s.id = r.source_id
LEFT JOIN editions e ON e.id = r.edition_id
WHERE (sqlc.narg(id)::UUID IS NULL OR r.id = sqlc.narg(id))
  AND (sqlc.narg(source_id)::UUID IS NULL OR r.source_id = sqlc.narg(source_id))
  AND (sqlc.narg(edition_id)::UUID IS NULL OR r.edition_id = sqlc.narg(edition_id))
  AND (sqlc.narg(language)::TEXT IS NULL OR l.tag = sqlc.narg(language))
  AND (sqlc.narg(state)::TEXT IS NULL OR r.state = sqlc.narg(state))
  AND (sqlc.narg(search)::TEXT IS NULL OR strpos(lower(r.slug || ' ' || COALESCE(r.name, '')), lower(sqlc.narg(search))) > 0)
ORDER BY r.name NULLS LAST, r.slug
LIMIT @page_limit OFFSET @page_offset;

-- name: CreateReciter :one
INSERT INTO reciters (slug, name, language_id, source_id, edition_id, kind, commissioned, style, riwayah, read_by_a_man, reads_added, reads_notes, reads_bismillah)
VALUES (@slug, sqlc.narg(name), @language_id, @source_id, sqlc.narg(edition_id), @kind, @commissioned, sqlc.narg(style), sqlc.narg(riwayah),
    sqlc.narg(read_by_a_man), sqlc.narg(reads_added), sqlc.narg(reads_notes), sqlc.narg(reads_bismillah))
RETURNING *;

-- name: GetReciter :one
SELECT * FROM reciters WHERE id = @id;

-- name: LockReciter :one
-- After the rows of its Sources, always.
SELECT * FROM reciters WHERE id = @id FOR UPDATE;

-- name: UpdateReciter :one
UPDATE reciters SET name = sqlc.narg(name), reads_added = sqlc.narg(reads_added), reads_notes = sqlc.narg(reads_notes),
    reads_bismillah = sqlc.narg(reads_bismillah), state = @state, updated_at = NOW()
WHERE id = @id
RETURNING *;

-- name: ListSourcesOfReciter :many
-- Its own and that of its Edition: a purge of either takes its files.
SELECT r.source_id FROM reciters r WHERE r.id = @id
UNION SELECT e.source_id FROM reciters r JOIN editions e ON e.id = r.edition_id WHERE r.id = @id;

-- name: CountWhatWasRead :one
-- What is still being stored is no file yet: whoever sends it is told that it was overtaken.
SELECT ((SELECT COUNT(*) FROM audio_files f WHERE f.reciter_id = @reciter_id AND f.is_current)
    + (SELECT COUNT(*) FROM audio_uploads u WHERE u.reciter_id = @reciter_id AND u.state IN ('waiting', 'measured')))::BIGINT AS files;

-- What a change of the way of reading lets go of, in this order.

-- name: LetFilesGo :exec
UPDATE audio_files SET is_current = FALSE, superseded_at = NOW() WHERE reciter_id = @reciter_id AND is_current;

-- name: DiscardUploads :exec
UPDATE audio_uploads SET state = 'discarded', finished_at = NOW() WHERE reciter_id = @reciter_id AND state IN ('storing', 'waiting', 'measured');

-- name: EndListeningChecks :execrows
-- Those that are about other files than there are now. A NULL Surah is all of them.
UPDATE listening_checks c SET ended_at = NOW()
WHERE c.reciter_id = @reciter_id AND (sqlc.narg(surah_id)::SMALLINT IS NULL OR c.surah_id = sqlc.narg(surah_id))
  AND c.ended_at IS NULL AND c.files_sha256 IS DISTINCT FROM surah_files_sha256(c.reciter_id, c.text_version_id, c.surah_id);

-- What was read.

-- name: ListPassages :many
SELECT p.ayah_from::SMALLINT AS ayah_from, p.ayah_to::SMALLINT AS ayah_to, p.text_sha256::TEXT AS text_sha256, is_read(p.text_sha256)::BOOLEAN AS is_read
FROM reciter_passages(@reciter_id, sqlc.narg(text_version_id)::UUID, @surah_id) p ORDER BY 1;

-- name: NewestTextOf :many
SELECT v.* FROM text_versions v WHERE v.edition_id = @edition_id AND v.passed_at IS NOT NULL AND v.state <> 'refused'
ORDER BY v.released_at DESC, v.created_at DESC, v.id LIMIT 1;

-- name: ListTextsForRecording :many
-- Every version of the Edition that anybody can name, the one released first at the top, with
-- one fingerprint over all that this Reciter reads in the Surah. One that was refused stays
-- in: it was released, and here it cannot be compared. Only when the same version was
-- imported again does the other row count. A refused file that says no version is nothing.
SELECT v.id, v.version, v.released_at, (v.passed_at IS NOT NULL AND v.state <> 'refused')::BOOLEAN AS has_passed, (v.state = 'refused')::BOOLEAN AS is_refused,
    COALESCE((SELECT encode(sha256(convert_to(string_agg(p.ayah_from || '-' || p.ayah_to || ' ' || p.text_sha256, E'\n' ORDER BY p.ayah_from), 'UTF8')), 'hex')
        FROM reciter_passages(r.id, v.id, @surah_id) p), '')::TEXT AS words_sha256
FROM reciters r JOIN text_versions v ON v.edition_id = r.edition_id
WHERE r.id = @reciter_id AND NOT (v.state = 'refused' AND (v.version = ''
    OR EXISTS (SELECT FROM text_versions o WHERE o.edition_id = v.edition_id AND o.version = v.version AND o.state <> 'refused')))
ORDER BY v.released_at NULLS LAST, v.version, v.id;

-- Uploads.

-- name: CreateAudioUploads :many
INSERT INTO audio_uploads (batch_id, reciter_id, surah_id, ayah_from, ayah_to, object_key, bytes, sha256, text_version_id, evidence, evidence_note, recorded_on, text_sha256, created_by)
SELECT @batch_id, @reciter_id::UUID, @surah_id, p.ayah_from, p.ayah_to, 'audio/' || @reciter_id::UUID || '/' || p.sha256 || '.mp3', p.bytes, p.sha256,
    sqlc.narg(text_version_id), @evidence, @evidence_note, sqlc.narg(recorded_on), p.text_sha256, sqlc.narg(created_by)
FROM (SELECT unnest(@ayahs_from::SMALLINT[]) AS ayah_from, unnest(@ayahs_to::SMALLINT[]) AS ayah_to, unnest(@bytes::BIGINT[]) AS bytes,
    unnest(@sha256s::TEXT[]) AS sha256, unnest(@text_sha256s::TEXT[]) AS text_sha256) p
RETURNING *;

-- name: ListUploadsOfBatch :many
SELECT * FROM audio_uploads WHERE batch_id = @batch_id ORDER BY ayah_from;

-- name: SetBatchWaiting :execrows
UPDATE audio_uploads SET state = 'waiting' WHERE batch_id = @batch_id AND state = 'storing';

-- name: DiscardStoring :execrows
UPDATE audio_uploads SET state = 'discarded', finished_at = NOW() WHERE batch_id = @batch_id AND state = 'storing';

-- name: GetAudioUpload :one
SELECT * FROM audio_uploads WHERE id = @id;

-- name: SetMeasured :exec
UPDATE audio_uploads SET state = 'measured', measures = @measures WHERE id = @id;

-- name: RefuseUpload :exec
UPDATE audio_uploads SET state = 'refused', problem_code = @code::TEXT, problem = @problem::TEXT, finished_at = NOW() WHERE id = @id;

-- name: RefuseRestOfBatch :execrows
UPDATE audio_uploads SET state = 'refused', problem_code = @code::TEXT, problem = @problem::TEXT, finished_at = NOW()
WHERE batch_id = @batch_id AND state = 'measured';

-- name: ListAudioUploads :many
SELECT sqlc.embed(u), c.name AS created_by_name, COUNT(*) OVER () AS total
FROM audio_uploads u
LEFT JOIN users c ON c.id = u.created_by AND c.deleted_at IS NULL
WHERE (sqlc.narg(reciter_id)::UUID IS NULL OR u.reciter_id = sqlc.narg(reciter_id))
  AND (sqlc.narg(batch_id)::UUID IS NULL OR u.batch_id = sqlc.narg(batch_id))
  AND (sqlc.narg(surah_id)::SMALLINT IS NULL OR u.surah_id = sqlc.narg(surah_id))
  AND (sqlc.narg(state)::TEXT IS NULL OR u.state = sqlc.narg(state))
  AND (sqlc.narg(ids)::UUID[] IS NULL OR u.id = ANY (sqlc.narg(ids)::UUID[]))
ORDER BY u.number DESC
LIMIT @page_limit OFFSET @page_offset;

-- Taking a batch, in this order. What came later stays current, whichever is measured first.

-- name: SupersedeByBatch :execrows
UPDATE audio_files f SET is_current = FALSE, superseded_at = NOW()
FROM audio_uploads u, audio_uploads o
WHERE u.batch_id = @batch_id AND o.id = f.upload_id AND o.number < u.number AND f.is_current
  AND (f.reciter_id, f.surah_id, f.ayah_from, f.ayah_to, f.text_sha256) = (u.reciter_id, u.surah_id, u.ayah_from, u.ayah_to, u.text_sha256);

-- name: CreateFilesOfBatch :execrows
INSERT INTO audio_files (reciter_id, kind, surah_id, ayah_from, ayah_to, upload_id, object_key, sha256, bytes,
    duration_ms, loudness_lufs, true_peak_db, bit_rate, sample_rate, channels, silence_start_ms, silence_end_ms, silence_inside_ms,
    full_scale_samples, noise_db, abrupt_end, tag_bytes, stray_bytes, findings,
    text_version_id, evidence, evidence_note, text_sha256, is_current, superseded_at)
SELECT u.reciter_id, 'hosted', u.surah_id, u.ayah_from, u.ayah_to, u.id, u.object_key, u.sha256, u.bytes,
    m.duration_ms, m.loudness_lufs, m.true_peak_db, m.bit_rate, m.sample_rate, m.channels, m.silence_start_ms, m.silence_end_ms, m.silence_inside_ms,
    m.full_scale_samples, m.noise_db, m.abrupt_end, m.tag_bytes, m.stray_bytes, m.findings,
    u.text_version_id, u.evidence, u.evidence_note, u.text_sha256, NOT later.there, CASE WHEN later.there THEN NOW() END
FROM audio_uploads u
CROSS JOIN LATERAL jsonb_to_record(u.measures) AS m (duration_ms INTEGER, loudness_lufs DOUBLE PRECISION, true_peak_db DOUBLE PRECISION,
    bit_rate INTEGER, sample_rate INTEGER, channels SMALLINT, silence_start_ms INTEGER, silence_end_ms INTEGER, silence_inside_ms INTEGER,
    full_scale_samples INTEGER, noise_db DOUBLE PRECISION, abrupt_end BOOLEAN, tag_bytes INTEGER, stray_bytes INTEGER, findings TEXT[])
CROSS JOIN LATERAL (SELECT EXISTS (SELECT FROM audio_files f WHERE f.is_current
    AND (f.reciter_id, f.surah_id, f.ayah_from, f.ayah_to, f.text_sha256) = (u.reciter_id, u.surah_id, u.ayah_from, u.ayah_to, u.text_sha256)) AS there) later
WHERE u.batch_id = @batch_id;

-- name: AcceptBatch :execrows
UPDATE audio_uploads SET state = 'accepted', finished_at = NOW() WHERE batch_id = @batch_id AND state = 'measured';

-- Tidying up.

-- name: ListCommissionedReciters :many
SELECT id FROM reciters WHERE commissioned ORDER BY id;

-- name: ListTakeKeys :many
SELECT DISTINCT unnest(take_keys)::TEXT FROM voice_confirmations WHERE reciter_id = @reciter_id;

-- name: ListLostUploads :many
-- Those whose job may have got lost. One that waits in the queue is found by the queue itself.
SELECT id FROM audio_uploads WHERE state = 'waiting' AND created_at < NOW() - INTERVAL '1 hour' ORDER BY number;

-- name: DiscardAbandoned :execrows
-- Whoever sent these never got an answer: the program ended before their files were stored.
UPDATE audio_uploads SET state = 'discarded', finished_at = NOW() WHERE state = 'storing' AND created_at < NOW() - INTERVAL '1 hour';

-- name: ListRecitersToTidy :many
SELECT DISTINCT reciter_id FROM audio_uploads WHERE let_go_at IS NULL AND finished_at < NOW() - INTERVAL '1 day' AND state IN ('refused', 'discarded') ORDER BY 1;

-- name: ListFilesToLetGo :many
-- What was refused or given up a day ago, and whether another row still needs the same file.
SELECT u.object_key, (EXISTS (SELECT FROM audio_files f WHERE f.reciter_id = u.reciter_id AND f.sha256 = u.sha256)
    OR EXISTS (SELECT FROM audio_uploads o WHERE o.reciter_id = u.reciter_id AND o.sha256 = u.sha256 AND o.let_go_at IS NULL
        AND (o.state IN ('storing', 'waiting', 'measured', 'accepted') OR o.finished_at >= NOW() - INTERVAL '1 day')))::BOOLEAN AS is_needed,
    array_agg(u.id ORDER BY u.id)::UUID[] AS upload_ids
FROM audio_uploads u
WHERE u.reciter_id = @reciter_id AND u.let_go_at IS NULL AND u.finished_at < NOW() - INTERVAL '1 day' AND u.state IN ('refused', 'discarded')
GROUP BY u.object_key, u.reciter_id, u.sha256 ORDER BY u.object_key LIMIT 100;

-- name: MarkLetGo :exec
UPDATE audio_uploads SET let_go_at = NOW() WHERE id = ANY (@ids::UUID[]);

-- What staff see.

-- name: ListRecording :many
-- Each passage of a text in one Surah or in all, with its current file and the last upload for it.
SELECT s.id AS surah_id, p.ayah_from::SMALLINT AS ayah_from, p.ayah_to::SMALLINT AS ayah_to, is_read(p.text_sha256)::BOOLEAN AS is_read,
    f.id AS file_id, u.id AS upload_id, u.state AS upload_state
FROM surahs s
CROSS JOIN LATERAL reciter_passages(@reciter_id, sqlc.narg(text_version_id)::UUID, s.id) p
LEFT JOIN audio_files f ON f.reciter_id = @reciter_id AND f.surah_id = s.id AND f.is_current
    AND (f.ayah_from, f.ayah_to, f.text_sha256) = (p.ayah_from, p.ayah_to, p.text_sha256)
LEFT JOIN (SELECT DISTINCT ON (a.surah_id, a.ayah_from, a.ayah_to, a.text_sha256) a.* FROM audio_uploads a WHERE a.reciter_id = @reciter_id
    ORDER BY a.surah_id, a.ayah_from, a.ayah_to, a.text_sha256, a.number DESC) n
    ON (n.surah_id, n.ayah_from, n.ayah_to, n.text_sha256) = (s.id, p.ayah_from, p.ayah_to, p.text_sha256)
LEFT JOIN audio_uploads u ON u.id = n.id
WHERE sqlc.narg(surah_id)::SMALLINT IS NULL OR s.id = sqlc.narg(surah_id)
ORDER BY s.id, p.ayah_from;

-- name: CountCurrentFiles :many
SELECT surah_id, COUNT(*) AS files FROM audio_files WHERE reciter_id = @reciter_id AND is_current GROUP BY surah_id;

-- name: SurahFilesSha256 :one
SELECT COALESCE(surah_files_sha256(@reciter_id, sqlc.narg(text_version_id)::UUID, @surah_id), '')::TEXT;

-- name: ListAudioFiles :many
SELECT sqlc.embed(f), COUNT(*) OVER () AS total,
    -- Two Bismillahs with the same sound are no surprise.
    COALESCE((SELECT jsonb_agg(jsonb_build_object('surah', o.surah_id, 'ayah_from', o.ayah_from, 'ayah_to', o.ayah_to, 'same_words', o.text_sha256 = f.text_sha256)
            ORDER BY o.surah_id, o.ayah_from)
        FROM audio_files o WHERE o.reciter_id = f.reciter_id AND o.sha256 = f.sha256 AND o.is_current
            AND (o.surah_id, o.ayah_from, o.ayah_to) <> (f.surah_id, f.ayah_from, f.ayah_to) AND (o.ayah_from > 0 OR f.ayah_from > 0)), '[]')::JSONB AS twins
FROM audio_files f
WHERE (sqlc.narg(id)::UUID IS NULL OR f.id = sqlc.narg(id))
  AND (sqlc.narg(reciter_id)::UUID IS NULL OR f.reciter_id = sqlc.narg(reciter_id))
  AND (sqlc.narg(surah_id)::SMALLINT IS NULL OR f.surah_id = sqlc.narg(surah_id))
  AND (sqlc.narg(ayah_from)::SMALLINT IS NULL OR f.ayah_from = sqlc.narg(ayah_from))
  AND (sqlc.narg(is_current)::BOOLEAN IS NULL OR f.is_current = sqlc.narg(is_current))
ORDER BY f.surah_id, f.ayah_from, f.is_current DESC, f.created_at DESC, f.id
LIMIT @page_limit OFFSET @page_offset;

-- Voice confirmations.

-- name: ListVoiceConfirmations :many
SELECT sqlc.embed(v), c.name AS created_by_name, w.name AS withdrawn_by_name, COUNT(*) OVER () AS total
FROM voice_confirmations v
LEFT JOIN users c ON c.id = v.created_by AND c.deleted_at IS NULL
LEFT JOIN users w ON w.id = v.withdrawn_by AND w.deleted_at IS NULL
WHERE (sqlc.narg(id)::UUID IS NULL OR v.id = sqlc.narg(id)) AND (sqlc.narg(reciter_id)::UUID IS NULL OR v.reciter_id = sqlc.narg(reciter_id))
ORDER BY v.withdrawn_at IS NOT NULL, v.created_at DESC, v.id
LIMIT @page_limit OFFSET @page_offset;

-- name: CreateVoiceConfirmation :one
INSERT INTO voice_confirmations (reciter_id, commissioned, confirmed_by, confirmed_on, document_key, document_name, document_type, document_bytes, document_sha256, take_keys, created_by)
VALUES (@reciter_id, @commissioned, @confirmed_by, @confirmed_on, @document_key, @document_name, @document_type, @document_bytes, @document_sha256, @take_keys, sqlc.narg(created_by))
RETURNING *;

-- name: GetVoiceConfirmation :one
SELECT * FROM voice_confirmations WHERE id = @id;

-- name: WithdrawVoiceConfirmation :one
UPDATE voice_confirmations SET withdrawn_at = NOW(), withdrawn_reason = @reason, withdrawn_by = sqlc.narg(withdrawn_by)
WHERE id = @id AND withdrawn_at IS NULL
RETURNING *;

-- name: ListSigners :many
SELECT confirmed_by FROM voice_confirmations WHERE reciter_id = @reciter_id AND withdrawn_at IS NULL;

-- name: WithdrawConfirmationsOfReciter :execrows
UPDATE voice_confirmations SET withdrawn_at = NOW(), withdrawn_reason = @reason, withdrawn_by = sqlc.narg(withdrawn_by)
WHERE reciter_id = @reciter_id AND withdrawn_at IS NULL;

-- Listening checks.

-- name: ListListeningChecks :many
SELECT sqlc.embed(k), c.name AS created_by_name, w.name AS withdrawn_by_name, COUNT(*) OVER () AS total
FROM listening_check_list k
LEFT JOIN users c ON c.id = k.created_by AND c.deleted_at IS NULL
LEFT JOIN users w ON w.id = k.withdrawn_by AND w.deleted_at IS NULL
WHERE (sqlc.narg(id)::UUID IS NULL OR k.id = sqlc.narg(id))
  AND (sqlc.narg(reciter_id)::UUID IS NULL OR k.reciter_id = sqlc.narg(reciter_id))
  AND (sqlc.narg(surah_id)::SMALLINT IS NULL OR k.surah_id = sqlc.narg(surah_id))
ORDER BY k.surah_id, k.created_at DESC, k.id
LIMIT @page_limit OFFSET @page_offset;

-- name: ListSurahsListenedTo :many
SELECT DISTINCT surah_id FROM listening_check_list
WHERE reciter_id = @reciter_id AND text_version_id IS NOT DISTINCT FROM sqlc.narg(text_version_id)::UUID AND holds;

-- name: CreateListeningCheck :one
INSERT INTO listening_checks (reciter_id, surah_id, text_version_id, listened_by, is_not_the_narrator, listened_to_all, files_sha256, created_by)
VALUES (@reciter_id, @surah_id, sqlc.narg(text_version_id), @listened_by, @is_not_the_narrator, @listened_to_all, @files_sha256, sqlc.narg(created_by))
RETURNING *;

-- name: ListOpenListeningChecks :many
SELECT id, listened_by FROM listening_checks WHERE reciter_id = @reciter_id AND ended_at IS NULL AND withdrawn_at IS NULL;

-- name: EndTheseListeningChecks :exec
UPDATE listening_checks SET ended_at = NOW() WHERE id = ANY (@ids::UUID[]) AND ended_at IS NULL;

-- name: GetListeningCheck :one
SELECT * FROM listening_checks WHERE id = @id;

-- name: WithdrawListeningCheck :one
UPDATE listening_checks SET withdrawn_at = NOW(), withdrawn_reason = @reason, withdrawn_by = sqlc.narg(withdrawn_by)
WHERE id = @id AND withdrawn_at IS NULL
RETURNING *;

-- Personal data.

-- name: WasStaff :one
-- Now or once: whoever leaves us is taken out of the groups first, and erased later.
SELECT (EXISTS (SELECT FROM group_user WHERE user_id = @user_id::UUID)
    OR EXISTS (SELECT FROM audit_log WHERE subject_type = 'user' AND subject_id = @user_id::UUID AND action IN ('group_membership.add', 'admin.grant'))
    OR EXISTS (SELECT FROM listening_checks WHERE created_by = @user_id::UUID)
    OR EXISTS (SELECT FROM voice_confirmations WHERE created_by = @user_id::UUID))::BOOLEAN;

-- name: ListOtherStaff :many
-- As WasStaff, but for whoever is still there beside this one.
SELECT u.id, u.name FROM users u
WHERE u.id <> @user_id::UUID AND (EXISTS (SELECT FROM group_user g WHERE g.user_id = u.id)
    OR EXISTS (SELECT FROM audit_log l WHERE l.subject_type = 'user' AND l.subject_id = u.id AND l.action IN ('group_membership.add', 'admin.grant')));

-- name: ListNamesOfWhoChecked :many
-- Every place with such a name, and who wrote it down. The log too: it outlives the checks of a
-- Source that was purged. Not what was recorded for us: the narrator signed that, and the name is
-- in the letter (S66).
SELECT 'listening_checks'::TEXT AS place, id, TRUE::BOOLEAN AS is_check, created_by AS written_by, listened_by AS name FROM listening_checks WHERE listened_by <> '–'
UNION ALL SELECT 'voice_confirmations', id, FALSE, created_by, confirmed_by FROM voice_confirmations WHERE NOT commissioned AND confirmed_by <> '–'
UNION ALL SELECT 'audit_log', id, TRUE, actor_user_id, (changes #>> '{listened_by,to}')::TEXT FROM audit_log
    WHERE subject_type = 'listening_check' AND changes #>> '{listened_by,to}' <> '–'
UNION ALL SELECT 'audit_log', id, FALSE, actor_user_id, (changes #>> '{confirmed_by,to}')::TEXT FROM audit_log
    WHERE subject_type = 'voice_confirmation' AND changes #>> '{commissioned,to}' = 'false' AND changes #>> '{confirmed_by,to}' <> '–';

-- name: ForgetNameInListeningChecks :exec
UPDATE listening_checks SET listened_by = '–' WHERE id = ANY (@ids::UUID[]);

-- name: ForgetNameInVoiceConfirmations :exec
UPDATE voice_confirmations SET confirmed_by = '–' WHERE id = ANY (@ids::UUID[]);

-- name: ForgetNameInAuditLog :exec
-- The trigger wants the id gone in the same step.
UPDATE audit_log
SET changes = audit_changes_without_name(subject_type, replace(changes::TEXT, @user_id::UUID::TEXT, '00000000-0000-0000-0000-000000000000')::JSONB)
WHERE id = ANY (@ids::UUID[]);

-- name: ForgetUploader :exec
UPDATE audio_uploads SET created_by = NULL WHERE created_by = @user_id::UUID;

-- name: ForgetConfirmationStaff :exec
UPDATE voice_confirmations
SET created_by = NULLIF(created_by, @user_id::UUID), withdrawn_by = NULLIF(withdrawn_by, @user_id::UUID)
WHERE created_by = @user_id::UUID OR withdrawn_by = @user_id::UUID;

-- name: ForgetListeningStaff :exec
UPDATE listening_checks
SET created_by = NULLIF(created_by, @user_id::UUID), withdrawn_by = NULLIF(withdrawn_by, @user_id::UUID)
WHERE created_by = @user_id::UUID OR withdrawn_by = @user_id::UUID;

-- What a purge of a Source takes: of its own Reciters, and of those who read its Editions.

-- name: ListRecitersOfSource :many
SELECT reciters_of_source(@source_id)::UUID AS id ORDER BY 1;

-- name: DeleteListeningChecksOfSource :execrows
DELETE FROM listening_checks WHERE reciter_id IN (SELECT reciters_of_source(@source_id));

-- name: DeleteAudioFilesOfSource :execrows
DELETE FROM audio_files WHERE reciter_id IN (SELECT reciters_of_source(@source_id));

-- name: DeleteAudioUploadsOfSource :execrows
DELETE FROM audio_uploads WHERE reciter_id IN (SELECT reciters_of_source(@source_id));

-- name: WithdrawConfirmationsOfSource :execrows
UPDATE voice_confirmations SET withdrawn_at = NOW(), withdrawn_reason = 'the Source was purged'
WHERE withdrawn_at IS NULL AND reciter_id IN (SELECT reciters_of_source(@source_id));

-- name: DisableRecitersOfSource :execrows
UPDATE reciters SET state = 'disabled', updated_at = NOW() WHERE state <> 'disabled' AND id IN (SELECT reciters_of_source(@source_id));
