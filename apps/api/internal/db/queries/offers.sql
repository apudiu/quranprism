-- What may be heard: publishing, the audio check, and what stopped being offered. The module
-- recitation owns these tables. The rule itself is in the migration.

-- name: ListSurahStandings :many
-- All 114, or one. Without a text: for what is served, else for the newest.
SELECT s.surah_id::SMALLINT AS surah_id, s.state::TEXT AS state, v.id AS text_version_id, COALESCE(s.files_sha256, '')::TEXT AS files_sha256,
    c.id AS audio_check_id, c.bismillah, s.open_findings::INTEGER AS open_findings, s.missing::TEXT[] AS missing,
    COALESCE(rs.reason, '')::TEXT AS reason, rs.decided_at, u.name AS decided_by_name,
    EXISTS (SELECT FROM offered_recitation o WHERE o.reciter_id = @reciter_id AND o.surah_id = s.surah_id)::BOOLEAN AS is_offered
FROM surah_standings(@reciter_id, sqlc.narg(text_version_id)::UUID, sqlc.narg(surah_id)::SMALLINT)
    s (surah_id, state, text_version_id, files_sha256, audio_check_id, bismillah, open_findings, missing)
LEFT JOIN text_versions v ON v.id = s.text_version_id
LEFT JOIN audio_checks c ON c.id = s.audio_check_id
LEFT JOIN reciter_surahs rs ON rs.reciter_id = @reciter_id AND rs.surah_id = s.surah_id
LEFT JOIN users u ON u.id = rs.decided_by AND u.deleted_at IS NULL
ORDER BY s.surah_id;

-- name: MissingForReciter :one
-- What a Reciter lacks before it can be published, and whether a published Surah of it lacks nothing.
SELECT a.missing::TEXT[] AS missing, EXISTS (SELECT FROM reciter_surahs rs
        CROSS JOIN LATERAL offer_of_surah(rs.reciter_id, rs.surah_id, rs.text_version_id, rs.files_sha256, a.only_latest) b (missing)
        WHERE rs.reciter_id = @reciter_id AND rs.state = 'published' AND b.missing = '{}')::BOOLEAN AS has_surah
FROM offer_of_reciter(@reciter_id, 'published', catalog_today()) a (missing, only_latest, selectable, is_demo);

-- name: ListPassagesWithoutFile :many
-- The holes of one Surah. Where is_read is false, only words that the translator added stand there (S88).
SELECT p.ayah_from::SMALLINT AS ayah_from, p.ayah_to::SMALLINT AS ayah_to, is_read(p.text_sha256)::BOOLEAN AS is_read
FROM reciter_passages(@reciter_id, sqlc.narg(text_version_id)::UUID, @surah_id) p (ayah_from, ayah_to, text_sha256)
WHERE p.ayah_from > 0 AND NOT EXISTS (SELECT FROM audio_files f WHERE f.reciter_id = @reciter_id AND f.surah_id = @surah_id AND f.is_current
    AND (f.ayah_from, f.ayah_to, f.text_sha256) = (p.ayah_from, p.ayah_to, p.text_sha256))
ORDER BY 1;

-- name: GetReciterSurah :one
SELECT * FROM reciter_surahs WHERE reciter_id = @reciter_id AND surah_id = @surah_id;

-- name: PublishReciterSurah :one
INSERT INTO reciter_surahs (reciter_id, surah_id, state, text_version_id, files_sha256, audio_check_id, bismillah, decided_by)
SELECT c.reciter_id, c.surah_id, 'published', c.text_version_id, c.files_sha256, c.id, c.bismillah, sqlc.narg(decided_by)::UUID
FROM audio_checks c WHERE c.id = @audio_check_id
ON CONFLICT (reciter_id, surah_id) DO UPDATE SET (state, text_version_id, files_sha256, audio_check_id, bismillah, reason, decided_by, decided_at)
    = (EXCLUDED.state, EXCLUDED.text_version_id, EXCLUDED.files_sha256, EXCLUDED.audio_check_id, EXCLUDED.bismillah, '', EXCLUDED.decided_by, NOW())
RETURNING *;

-- name: WithdrawReciterSurah :one
UPDATE reciter_surahs SET state = 'withdrawn', reason = @reason, decided_by = sqlc.narg(decided_by), decided_at = NOW()
WHERE reciter_id = @reciter_id AND surah_id = @surah_id AND state = 'published'
RETURNING *;

-- name: WithdrawWhatFell :many
-- What does not stand any more: without all of its files, or with others than were checked. A NULL Surah is all of them.
UPDATE reciter_surahs rs SET state = 'withdrawn', reason = @reason, decided_by = NULL, decided_at = NOW()
WHERE rs.reciter_id = @reciter_id AND rs.state = 'published' AND (sqlc.narg(surah_id)::SMALLINT IS NULL OR rs.surah_id = sqlc.narg(surah_id))
  AND (NOT surah_stands(rs) OR EXISTS (SELECT FROM text_versions v WHERE v.id = rs.text_version_id AND v.state <> 'published'))
RETURNING rs.surah_id;

-- name: ListRecitersThatFell :many
SELECT DISTINCT rs.reciter_id FROM reciter_surahs rs WHERE rs.state = 'published'
    AND (NOT surah_stands(rs) OR EXISTS (SELECT FROM text_versions v WHERE v.id = rs.text_version_id AND v.state <> 'published')) ORDER BY 1;

-- name: FixReading :exec
-- With the first Surah that is published: from then on, what is read cannot change (REC-14).
UPDATE reciters SET reading_fixed_at = NOW(), updated_at = NOW() WHERE id = @id AND reading_fixed_at IS NULL;

-- The audio check (ADM-20).

-- name: ListAudioFindings :many
SELECT f.surah_id::SMALLINT AS surah_id, f.ayah_from::SMALLINT AS ayah_from, f.ayah_to::SMALLINT AS ayah_to, f.file_id::UUID AS file_id, f.finding::TEXT AS finding,
    f.about::TEXT[] AS about, COALESCE(f.expected_ms, 0)::INTEGER AS expected_ms, a.duration_ms, f.is_cleared::BOOLEAN AS is_cleared,
    COALESCE(c.reason, '')::TEXT AS reason, c.created_at AS cleared_at, u.name AS cleared_by_name
FROM audio_findings(@reciter_id, sqlc.narg(text_version_id)::UUID, sqlc.narg(surah_id)::SMALLINT)
    f (surah_id, ayah_from, ayah_to, file_id, finding, about, expected_ms, is_cleared)
JOIN audio_files a ON a.id = f.file_id
LEFT JOIN audio_clearings c ON c.id = (SELECT k.id FROM audio_clearings k WHERE k.file_id = f.file_id AND k.finding = f.finding AND f.about <@ k.about
    ORDER BY k.created_at DESC, k.id LIMIT 1)
LEFT JOIN users u ON u.id = c.created_by AND u.deleted_at IS NULL
ORDER BY f.is_cleared, f.surah_id, f.ayah_from, f.finding;

-- name: OpenAudio :exec
INSERT INTO audio_openings (file_id, user_id, what) VALUES (@file_id, @user_id, @what) ON CONFLICT (file_id, user_id, what) DO UPDATE SET opened_at = NOW();

-- name: HasOpenedAudio :one
SELECT EXISTS (SELECT FROM audio_openings WHERE file_id = @file_id AND user_id = @user_id AND what = @what);

-- name: ForgetOldOpenings :exec
DELETE FROM audio_openings WHERE opened_at < NOW() - INTERVAL '30 days';

-- name: ClearAudioFinding :one
INSERT INTO audio_clearings (file_id, finding, about, reason, created_by) VALUES (@file_id, @finding, @about, @reason, sqlc.narg(created_by)) RETURNING *;

-- name: ListListeningChecksThatHold :many
SELECT k.* FROM listening_checks_of(@reciter_id, @surah_id, sqlc.narg(text_version_id)::UUID, @files_sha256) k ORDER BY k.created_at DESC, k.id;

-- name: CreateAudioCheck :one
INSERT INTO audio_checks (reciter_id, surah_id, text_version_id, files_sha256, listening_check_id, bismillah, created_by)
VALUES (@reciter_id, @surah_id, sqlc.narg(text_version_id), @files_sha256, @listening_check_id, sqlc.narg(bismillah), sqlc.narg(created_by))
RETURNING *;

-- What stopped being offered. One at a time looks, so that the numbers go up in the order in which they can be read.

-- name: LockOffers :exec
SELECT pg_advisory_xact_lock(hashtextextended('offers', 0));

-- name: EndOffers :execrows
WITH now_offered AS MATERIALIZED (SELECT o.reciter_id, o.surah_id FROM offered_recitation o),
gone AS (DELETE FROM offers_seen s WHERE NOT EXISTS (SELECT FROM now_offered n WHERE (n.reciter_id, n.surah_id) = (s.reciter_id, s.surah_id)) RETURNING s.reciter_id, s.surah_id),
new AS (INSERT INTO offers_seen (reciter_id, surah_id) SELECT n.reciter_id, n.surah_id FROM now_offered n ON CONFLICT DO NOTHING)
INSERT INTO offer_endings (reciter_id, surah_id, reasons)
SELECT g.reciter_id, g.surah_id, a.missing || COALESCE(b.missing, '{}') || CASE WHEN rs.state = 'published' THEN '{}' ELSE ARRAY ['surah.published'] END
FROM gone g
JOIN reciters r ON r.id = g.reciter_id
CROSS JOIN LATERAL offer_of_reciter(r.id, r.state, catalog_today()) a (missing, only_latest, selectable, is_demo)
LEFT JOIN reciter_surahs rs ON (rs.reciter_id, rs.surah_id) = (g.reciter_id, g.surah_id)
LEFT JOIN LATERAL offer_of_surah(r.id, rs.surah_id, rs.text_version_id, rs.files_sha256, a.only_latest) b (missing) ON rs.state = 'published'
ORDER BY g.reciter_id, g.surah_id;

-- name: EndOffersInCountries :execrows
-- Those that are offered elsewhere. What a Reciter was blocked in when it was seen first is no end.
WITH blocked AS MATERIALIZED (
    SELECT r.id AS reciter_id, r.edition_id, r.source_id, e.source_id AS edition_source, blocked_countries(r.id, catalog_today()) AS countries
    FROM reciters r LEFT JOIN editions e ON e.id = r.edition_id WHERE EXISTS (SELECT FROM offers_seen s WHERE s.reciter_id = r.id)
), more AS (
    SELECT b.*, ARRAY (SELECT unnest(b.countries) EXCEPT SELECT unnest(s.countries) ORDER BY 1) AS added FROM blocked b JOIN blocks_seen s ON s.reciter_id = b.reciter_id
), seen AS (
    INSERT INTO blocks_seen (reciter_id, countries) SELECT reciter_id, countries FROM blocked
    ON CONFLICT (reciter_id) DO UPDATE SET countries = EXCLUDED.countries WHERE blocks_seen.countries <> EXCLUDED.countries
)
INSERT INTO offer_endings (reciter_id, countries, reasons)
SELECT m.reciter_id, array_agg(x.country ORDER BY x.country), ARRAY [x.reason]
FROM more m
CROSS JOIN LATERAL (
    SELECT c AS country, CASE WHEN EXISTS (SELECT FROM country_blocks k WHERE k.country = c
            AND (k.reciter_id = m.reciter_id OR k.edition_id = m.edition_id OR k.source_id = m.source_id OR k.source_id = m.edition_source))
        THEN 'country.blocked' ELSE 'country.permission' END AS reason
    FROM unnest(m.added) c
) x
GROUP BY m.reciter_id, x.reason ORDER BY m.reciter_id, x.reason;

-- name: AddOfferListener :exec
-- One that is new hears of what ends from now on.
INSERT INTO offer_listeners (name, told_to) SELECT @name, COALESCE(MAX(id), 0) FROM offer_endings ON CONFLICT DO NOTHING;

-- name: LockOfferListener :one
SELECT told_to FROM offer_listeners WHERE name = @name FOR UPDATE;

-- name: ListOfferEndings :many
SELECT * FROM offer_endings WHERE id > @after ORDER BY id LIMIT @page_limit;

-- name: SetOfferListener :exec
UPDATE offer_listeners SET told_to = @told_to WHERE name = @name;

-- What will stop being offered (ADM-16), if nobody does anything.

-- name: ListOffersEndingSoon :many
-- Asks the rule for the day after each day on which some permission ends, and says what is
-- gone then that is offered today. The first such day of each Reciter counts. The rule knows a
-- day only by the permissions, so between two turns of its own ones, all days have the same
-- answer for a Reciter, and only the first of them is asked for.
WITH days AS MATERIALIZED (
    SELECT DISTINCT e.last_day FROM permission_ending e WHERE e.last_day <= catalog_today() + @within_days::INTEGER
), turns AS MATERIALIZED (
    -- From here on another record counts than before. One too many costs time, one too few an end.
    SELECT DISTINCT r.id AS reciter_id, x.day::DATE AS day
    FROM reciters r LEFT JOIN editions e ON e.id = r.edition_id
    JOIN permission_records p ON p.source_id IN (r.source_id, e.source_id) AND p.withdrawn_at IS NULL
    LEFT JOIN permission_records n ON n.follows_id = p.id
    CROSS JOIN LATERAL (VALUES (p.valid_from), (p.valid_until + 1), (n.valid_from)) x (day)
    WHERE x.day > catalog_today()
      AND (p.whole_source OR EXISTS (SELECT FROM permission_scope s WHERE s.record_id = p.id AND (s.edition_id = r.edition_id OR s.reciter_id = r.id)))
), asked AS MATERIALIZED (
    SELECT u.reciter_id, u.day, MIN(d.last_day) AS last_day
    FROM (SELECT reciter_id, day, LEAD(day) OVER (PARTITION BY reciter_id ORDER BY day) AS next FROM turns) u
    JOIN days d ON d.last_day + 1 >= u.day AND (u.next IS NULL OR d.last_day + 1 < u.next)
    GROUP BY u.reciter_id, u.day
), today AS MATERIALIZED (
    SELECT o.reciter_id, array_agg(o.surah_id) AS surahs, blocked_countries(o.reciter_id, catalog_today()) AS blocked
    FROM offered_recitation o WHERE o.reciter_id IN (SELECT reciter_id FROM asked) GROUP BY o.reciter_id
), later AS MATERIALIZED (
    SELECT t.reciter_id, d.last_day, a.missing, t.blocked,
        -- Of what a Surah needs by itself, only the newest text depends on the day: whether it is
        -- asked for. Where it is today already, the text of all that is offered is that one.
        CASE WHEN a.missing <> '{}' THEN t.surahs WHEN NOT a.only_latest OR n.only_latest THEN '{}' ELSE ARRAY (SELECT rs.surah_id FROM reciter_surahs rs
            CROSS JOIN LATERAL offer_of_surah(rs.reciter_id, rs.surah_id, rs.text_version_id, rs.files_sha256, a.only_latest) b (missing)
            WHERE rs.reciter_id = t.reciter_id AND rs.surah_id = ANY (t.surahs) AND b.missing <> '{}') END AS ending
    FROM today t JOIN asked d ON d.reciter_id = t.reciter_id JOIN reciters r ON r.id = t.reciter_id
    CROSS JOIN LATERAL offer_of_reciter(r.id, r.state, catalog_today()) n (missing, only_latest, selectable, is_demo)
    CROSS JOIN LATERAL offer_of_reciter(r.id, r.state, d.last_day + 1) a (missing, only_latest, selectable, is_demo)
), found AS (
    SELECT l.reciter_id, l.last_day, l.ending, CASE WHEN l.missing <> '{}' THEN l.missing WHEN l.ending <> '{}' THEN ARRAY ['text.latest'] ELSE '{}' END AS missing,
        CASE WHEN l.missing <> '{}' THEN '{}' ELSE ARRAY (SELECT unnest(blocked_countries(l.reciter_id, l.last_day + 1)) EXCEPT SELECT unnest(l.blocked) ORDER BY 1) END AS countries
    FROM later l
)
SELECT DISTINCT ON (f.last_day, r.name, r.slug) r.id AS reciter_id, r.slug, r.name, f.last_day::DATE AS last_day, (f.last_day - catalog_today())::INTEGER AS days_left,
    ARRAY (SELECT unnest(f.ending) ORDER BY 1)::SMALLINT[] AS surahs, f.missing::TEXT[] AS missing, f.countries::TEXT[] AS countries
FROM found f JOIN reciters r ON r.id = f.reciter_id
WHERE (f.ending <> '{}' OR f.countries <> '{}')
  AND NOT EXISTS (SELECT FROM found g WHERE g.reciter_id = f.reciter_id AND g.last_day < f.last_day AND g.ending @> f.ending AND g.countries @> f.countries)
ORDER BY f.last_day, r.name NULLS LAST, r.slug;

-- Personal data.

-- name: ForgetWhoPublished :exec
UPDATE reciter_surahs SET decided_by = NULL WHERE decided_by = @user_id::UUID;

-- name: ForgetWhoChecked :exec
UPDATE audio_checks SET created_by = NULL WHERE created_by = @user_id::UUID;

-- name: ForgetWhoCleared :exec
UPDATE audio_clearings SET created_by = NULL WHERE created_by = @user_id::UUID;

-- name: ForgetWhoOpened :exec
DELETE FROM audio_openings WHERE user_id = @user_id::UUID;

-- What a purge of a Source takes, before the listening checks and the files.

-- name: DeleteReciterSurahsOfSource :execrows
DELETE FROM reciter_surahs WHERE reciter_id IN (SELECT reciters_of_source(@source_id));

-- name: DeleteAudioChecksOfSource :execrows
DELETE FROM audio_checks WHERE reciter_id IN (SELECT reciters_of_source(@source_id));

-- name: DeleteAudioClearingsOfSource :execrows
DELETE FROM audio_clearings WHERE file_id IN (SELECT f.id FROM audio_files f WHERE f.reciter_id IN (SELECT reciters_of_source(@source_id)));

-- name: DeleteAudioOpeningsOfSource :execrows
DELETE FROM audio_openings WHERE file_id IN (SELECT f.id FROM audio_files f WHERE f.reciter_id IN (SELECT reciters_of_source(@source_id)));

-- name: GetAudioFile :one
SELECT * FROM audio_files WHERE id = @id;

-- name: ListBlockedCountries :many
SELECT unnest(blocked_countries(@reciter_id, catalog_today()))::TEXT ORDER BY 1;
