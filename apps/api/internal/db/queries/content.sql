-- Reading for the public.

-- name: IsArabicServed :one
SELECT (refused_since IS NULL AND checked_at IS NOT NULL)::BOOLEAN AS served FROM arabic_sources;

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

-- name: LimitLockWait :exec
SELECT set_config('lock_timeout', @wait::TEXT, TRUE);

-- name: CreateArabicSource :exec
INSERT INTO arabic_sources (version, name, url, license, notice, lines_sha256, data_file_sha256, words_sha256)
VALUES (@version, @name, @url, @license, @notice, @lines_sha256, @data_file_sha256, @words_sha256);

-- name: SetArabicWords :exec
UPDATE arabic_sources SET words_sha256 = @words_sha256 WHERE words_sha256 <> @words_sha256;

-- name: PassArabic :exec
UPDATE arabic_sources SET checked_at = NOW(), refused_since = NULL, findings = '{}', overdue_since = NULL;

-- name: RefuseArabic :exec
UPDATE arabic_sources SET refused_since = COALESCE(refused_since, NOW()), findings = @findings;

-- name: GetArabicCheckAge :one
SELECT COALESCE(checked_at, ingested_at)::TIMESTAMPTZ AS last,
    (COALESCE(checked_at, ingested_at) < NOW() - INTERVAL '36 hours')::BOOLEAN AS overdue
FROM arabic_sources;

-- name: MarkArabicOverdue :execrows
UPDATE arabic_sources SET overdue_since = NOW()
WHERE overdue_since IS NULL AND COALESCE(checked_at, ingested_at) < NOW() - INTERVAL '36 hours';

-- name: ListStoredSurahs :many
SELECT * FROM surahs ORDER BY id;

-- name: ListStoredAyahs :many
SELECT * FROM ayahs ORDER BY ordinal;

-- name: ListStoredMeanings :many
SELECT * FROM surah_meanings ORDER BY surah_id, language;

-- name: ListStoredSajdahNotes :many
SELECT * FROM sajdah_notes ORDER BY surah_id, ayah_number;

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

-- name: DeleteSurahMeaning :execrows
DELETE FROM surah_meanings WHERE surah_id = @surah_id AND language = @language;

-- name: DeleteSajdahNote :execrows
DELETE FROM sajdah_notes WHERE surah_id = @surah_id AND ayah_number = @ayah_number;
