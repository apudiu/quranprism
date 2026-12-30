-- Reading for the public.

-- name: IsArabicServed :one
SELECT (refused_since IS NULL)::BOOLEAN AS served FROM arabic_sources;

-- name: ListSurahs :many
SELECT s.*, COALESCE(m.meaning, '')::TEXT AS meaning, COALESCE(m.reviewed, FALSE)::BOOLEAN AS meaning_reviewed
FROM surahs s
LEFT JOIN surah_meanings m ON m.surah_id = s.id AND m.language = @language
ORDER BY s.id;

-- name: GetSurah :one
SELECT s.*, COALESCE(m.meaning, '')::TEXT AS meaning, COALESCE(m.reviewed, FALSE)::BOOLEAN AS meaning_reviewed
FROM surahs s
LEFT JOIN surah_meanings m ON m.surah_id = s.id AND m.language = @language
WHERE s.id = @id;

-- name: ListAyahsOfSurah :many
SELECT a.*, (n.surah_id IS NOT NULL)::BOOLEAN AS is_sajdah,
    COALESCE(n.not_counted_by, '{}')::TEXT[] AS not_counted_by, COALESCE(n.reviewed, FALSE)::BOOLEAN AS sajdah_reviewed
FROM ayahs a
LEFT JOIN sajdah_notes n ON n.surah_id = a.surah_id AND n.ayah_number = a.number
WHERE a.surah_id = @surah_id AND (sqlc.narg(number)::SMALLINT IS NULL OR a.number = sqlc.narg(number)::SMALLINT)
ORDER BY a.number;

-- name: ListJuz :many
SELECT b.juz, b.ayah_count, f.surah_id AS surah_from, f.number AS ayah_from, l.surah_id AS surah_to, l.number AS ayah_to
FROM (
    SELECT juz, MIN(ordinal)::SMALLINT AS first, MAX(ordinal)::SMALLINT AS last, COUNT(*)::SMALLINT AS ayah_count
    FROM ayahs GROUP BY juz
) b
JOIN ayahs f ON f.ordinal = b.first
JOIN ayahs l ON l.ordinal = b.last
ORDER BY b.juz;

-- Ingest and the check.

-- name: LockIngest :exec
SELECT pg_advisory_xact_lock(hashtext('content:ingest'));

-- name: LockArabicSource :one
SELECT * FROM arabic_sources FOR UPDATE;

-- name: CreateArabicSource :exec
INSERT INTO arabic_sources (version, name, url, license, notice, lines_sha256, data_file_sha256)
VALUES (@version, @name, @url, @license, @notice, @lines_sha256, @data_file_sha256);

-- name: SetArabicFindings :exec
UPDATE arabic_sources
SET findings = @findings, refused_since = CASE WHEN @refused::BOOLEAN THEN COALESCE(refused_since, NOW()) END;

-- name: ListStoredSurahs :many
SELECT * FROM surahs ORDER BY id;

-- name: ListStoredAyahs :many
SELECT * FROM ayahs ORDER BY ordinal;

-- name: CreateSurahs :copyfrom
INSERT INTO surahs (id, name_arabic, name, revelation_place, revelation_order, ayah_count, bismillah)
VALUES ($1, $2, $3, $4, $5, $6, $7);

-- name: CreateAyahs :copyfrom
INSERT INTO ayahs (surah_id, number, ordinal, text, sha256, juz, hizb, hizb_quarter)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8);

-- name: RenameSurah :execrows
UPDATE surahs SET name = @name WHERE id = @id AND name <> @name;

-- name: PutSurahMeaning :execrows
INSERT INTO surah_meanings (surah_id, language, meaning, reviewed)
VALUES (@surah_id, @language, @meaning, @reviewed)
ON CONFLICT (surah_id, language) DO UPDATE SET meaning = excluded.meaning, reviewed = excluded.reviewed
WHERE (surah_meanings.meaning, surah_meanings.reviewed) IS DISTINCT FROM (excluded.meaning, excluded.reviewed);

-- name: PutSajdahNote :execrows
INSERT INTO sajdah_notes (surah_id, ayah_number, not_counted_by, reviewed)
VALUES (@surah_id, @ayah_number, @not_counted_by, @reviewed)
ON CONFLICT (surah_id, ayah_number) DO UPDATE SET not_counted_by = excluded.not_counted_by, reviewed = excluded.reviewed
WHERE (sajdah_notes.not_counted_by, sajdah_notes.reviewed) IS DISTINCT FROM (excluded.not_counted_by, excluded.reviewed);
