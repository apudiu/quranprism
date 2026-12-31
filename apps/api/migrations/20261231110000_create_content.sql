-- +goose Up
-- The Arabic text and what belongs to it (docs/prd/content.md). `qp content:ingest` fills
-- these tables from the files that are part of the program; nobody else writes to them.

-- +goose StatementBegin
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% of % is refused: these rows are only added', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'integrity_constraint_violation';
END
$$;
-- +goose StatementEnd

-- The release that is served: one row. A new release comes by a migration that says so.
CREATE TABLE arabic_sources (
    version          TEXT PRIMARY KEY,
    name             TEXT NOT NULL,
    url              TEXT NOT NULL,
    license          TEXT NOT NULL,
    notice           TEXT NOT NULL, -- has to stay with the text, word for word
    lines_sha256     TEXT NOT NULL, -- over the lines of the Ayahs, not over the file (ADR 0002)
    data_file_sha256 TEXT NOT NULL,
    ingested_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Set by a check that found something: from then on nothing of the text is served.
    refused_since    TIMESTAMPTZ,
    findings         TEXT[] NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX only_one_arabic_source ON arabic_sources ((TRUE));

CREATE TABLE surahs (
    id               SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 114),
    name_arabic      TEXT NOT NULL,
    name             TEXT NOT NULL, -- in Latin letters
    revelation_place TEXT NOT NULL CHECK (revelation_place IN ('makkah', 'madinah')),
    revelation_order SMALLINT NOT NULL UNIQUE CHECK (revelation_order BETWEEN 1 AND 114),
    ayah_count       SMALLINT NOT NULL CHECK (ayah_count > 0),
    -- As this Surah has it: before 95 and 97 it is written differently. None in 1, where it
    -- is Ayah 1, and none in 9 (CON-5).
    bismillah        TEXT CHECK ((bismillah IS NULL) = (id IN (1, 9)))
);

CREATE TABLE surah_meanings (
    surah_id SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    language TEXT NOT NULL,
    meaning  TEXT NOT NULL,
    reviewed BOOLEAN NOT NULL,
    PRIMARY KEY (surah_id, language)
);

CREATE TABLE ayahs (
    surah_id     SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    number       SMALLINT NOT NULL CHECK (number > 0),
    ordinal      SMALLINT NOT NULL UNIQUE CHECK (ordinal BETWEEN 1 AND 6236),
    text         TEXT NOT NULL CHECK (text <> ''),
    sha256       TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    juz          SMALLINT NOT NULL CHECK (juz BETWEEN 1 AND 30),
    hizb         SMALLINT NOT NULL CHECK (hizb BETWEEN 1 AND 60),
    hizb_quarter SMALLINT NOT NULL CHECK (hizb_quarter BETWEEN 1 AND 240),
    PRIMARY KEY (surah_id, number)
);

-- Which schools do not count a sajdah, as far as our source says. No ruling (CON-6).
CREATE TABLE sajdah_notes (
    surah_id       SMALLINT NOT NULL,
    ayah_number    SMALLINT NOT NULL,
    not_counted_by TEXT[] NOT NULL CHECK (not_counted_by <@ ARRAY ['hanafi', 'maliki', 'shafii', 'hanbali']),
    reviewed       BOOLEAN NOT NULL, -- by a scholar
    PRIMARY KEY (surah_id, ayah_number),
    FOREIGN KEY (surah_id, ayah_number) REFERENCES ayahs (surah_id, number) ON DELETE RESTRICT
);

CREATE TRIGGER ayahs_are_only_added BEFORE UPDATE OR DELETE ON ayahs
    FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER ayahs_are_not_emptied BEFORE TRUNCATE ON ayahs
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
-- All but the name in Latin letters, whose spelling is ours.
CREATE TRIGGER surahs_are_only_added
    BEFORE DELETE OR UPDATE OF id, name_arabic, revelation_place, revelation_order, ayah_count, bismillah ON surahs
    FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER surahs_are_not_emptied BEFORE TRUNCATE ON surahs
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- +goose Down
DROP TABLE sajdah_notes, ayahs, surah_meanings, surahs, arabic_sources;
DROP FUNCTION refuse_change();
