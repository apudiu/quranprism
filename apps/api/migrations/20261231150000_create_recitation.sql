-- +goose Up
-- The voices and their files (docs/prd/recitation.md, ADR 0002). A file is stored as it came
-- and never changed, and nobody can put it to a text that it was not read from: what the
-- program is trusted to do right, the constraints here look at once more.

-- One voice in one Language (REC-1). An Arabic one has a style and a reading; every other
-- one is bound to exactly one Edition and says what of it is read (REC-2, REC-3, REC-14).
CREATE TABLE reciters (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug            TEXT NOT NULL CONSTRAINT reciters_slug_unique UNIQUE
        CONSTRAINT reciters_slug CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name            TEXT CONSTRAINT reciters_name CHECK (is_visible(name)), -- NULL: not named by the publisher (SRC-7)
    language_id     UUID NOT NULL REFERENCES languages (id) ON DELETE RESTRICT,
    source_id       UUID NOT NULL REFERENCES sources (id) ON DELETE RESTRICT,
    edition_id      UUID REFERENCES editions (id) ON DELETE RESTRICT, -- may be of another Source
    kind            TEXT NOT NULL CHECK (kind IN ('hosted', 'streamed')), -- REC-16
    commissioned    BOOLEAN NOT NULL, -- recorded for us, and not by the publisher
    style           TEXT CHECK (style IN ('murattal', 'mujawwad', 'muallim')),
    riwayah         TEXT CONSTRAINT reciters_riwayah CHECK (riwayah = 'hafs'), -- REC-12
    read_by_a_man   BOOLEAN, -- REC-13, confirmed by whoever created the row
    reads_added     BOOLEAN, -- the translator's own words in brackets
    reads_notes     BOOLEAN,
    reads_bismillah BOOLEAN,
    -- From the first Surah that is published on, what is read cannot change any more. The
    -- slice that publishes sets it.
    reading_fixed_at TIMESTAMPTZ,
    read_since       TIMESTAMPTZ NOT NULL DEFAULT NOW(), -- in this way; kept by the trigger
    state           TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'demo', 'published', 'disabled')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT reciters_of_arabic CHECK (edition_id IS NOT NULL
        OR (style IS NOT NULL AND riwayah IS NOT NULL AND num_nonnulls(reads_added, reads_notes, reads_bismillah) = 0)),
    CONSTRAINT reciters_of_arabic_are_men CHECK (edition_id IS NOT NULL OR read_by_a_man IS TRUE),
    CONSTRAINT reciters_of_translations CHECK (edition_id IS NULL
        OR (num_nonnulls(style, riwayah, read_by_a_man) = 0 AND num_nonnulls(reads_added, reads_notes, reads_bismillah) = 3)),
    CONSTRAINT reciters_commissioned_are_named CHECK (NOT commissioned OR name IS NOT NULL), -- SRC-6
    CONSTRAINT reciters_of_a_source UNIQUE (id, source_id), -- for permission_scope
    CONSTRAINT reciters_of_a_kind UNIQUE (id, kind),        -- for audio_files
    CONSTRAINT reciters_by_order UNIQUE (id, commissioned)  -- for voice_confirmations
);
CREATE INDEX idx_reciters_source_id ON reciters (source_id);
CREATE INDEX idx_reciters_edition_id ON reciters (edition_id);
CREATE INDEX idx_reciters_language_id ON reciters (language_id);

-- The files that arrived, one row for each, from the moment before one is stored (ADM-8).
--
--   storing -> waiting -> measured -> accepted
--
-- storing: the row is there and its file may be. waiting: for the job that measures it.
-- measured: the others of its batch are not done yet. accepted: audio_files has it. In
-- refused and discarded ends what is not taken; its file goes after a day.
CREATE TABLE audio_uploads (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    number          BIGINT NOT NULL GENERATED ALWAYS AS IDENTITY UNIQUE, -- the order in which they came, which decides what is current
    batch_id        UUID NOT NULL, -- of one request: a single file, or all of a zip, which is taken whole or not at all
    reciter_id      UUID NOT NULL REFERENCES reciters (id) ON DELETE RESTRICT,
    surah_id        SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    ayah_from       SMALLINT NOT NULL, -- 0 is the Bismillah (REC-18)
    ayah_to         SMALLINT NOT NULL,
    object_key      TEXT NOT NULL,
    bytes           BIGINT NOT NULL CHECK (bytes > 0),
    sha256          TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    -- What was read, and how we know (contracts 4). None for Arabic, which has one text.
    text_version_id UUID REFERENCES text_versions (id) ON DELETE RESTRICT,
    evidence        TEXT NOT NULL CHECK (evidence IN ('', 'publisher_statement', 'own_recording', 'listening', 'same_words')),
    evidence_note   TEXT NOT NULL,
    recorded_on     DATE,
    text_sha256     TEXT NOT NULL, -- of the words, as this Reciter reads them
    state           TEXT NOT NULL DEFAULT 'storing' CONSTRAINT audio_uploads_state
        CHECK (state IN ('storing', 'waiting', 'measured', 'accepted', 'refused', 'discarded')),
    measures        JSONB,
    problem_code    TEXT NOT NULL DEFAULT '',
    problem         TEXT NOT NULL DEFAULT '', -- for staff
    created_by      UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at     TIMESTAMPTZ,
    let_go_at       TIMESTAMPTZ, -- since then this row holds no file any more
    CONSTRAINT audio_uploads_once_in_a_batch UNIQUE (batch_id, surah_id, ayah_from),
    CONSTRAINT audio_uploads_key CHECK (object_key = 'audio/' || reciter_id || '/' || sha256 || '.mp3'),
    CONSTRAINT audio_uploads_evidence CHECK ((text_version_id IS NULL) = (evidence = '') AND (evidence = '' OR is_visible(evidence_note))),
    CONSTRAINT audio_uploads_day CHECK ((recorded_on IS NOT NULL) = (evidence = 'same_words')),
    CONSTRAINT audio_uploads_measured CHECK (state NOT IN ('measured', 'accepted') OR measures IS NOT NULL),
    CONSTRAINT audio_uploads_refused_why CHECK ((state = 'refused') = (problem_code <> '') AND (state = 'refused') = is_visible(problem)),
    CONSTRAINT audio_uploads_finished CHECK ((state IN ('accepted', 'refused', 'discarded')) = (finished_at IS NOT NULL)),
    CONSTRAINT audio_uploads_keep_what_is_used CHECK (let_go_at IS NULL OR state IN ('refused', 'discarded'))
);
CREATE INDEX idx_audio_uploads_place ON audio_uploads (reciter_id, surah_id, ayah_from);
CREATE INDEX idx_audio_uploads_file ON audio_uploads (reciter_id, sha256);
CREATE INDEX idx_audio_uploads_text ON audio_uploads (text_version_id);
CREATE INDEX idx_audio_uploads_created_by ON audio_uploads (created_by) WHERE created_by IS NOT NULL; -- for whoever leaves
CREATE INDEX idx_audio_uploads_open ON audio_uploads (created_at) WHERE state IN ('storing', 'waiting');

-- What there is to listen to (REC-4). Written once, by the job that has measured the file.
CREATE TABLE audio_files (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reciter_id        UUID NOT NULL,
    kind              TEXT NOT NULL,
    surah_id          SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    ayah_from         SMALLINT NOT NULL,
    ayah_to           SMALLINT NOT NULL,
    upload_id         UUID CONSTRAINT audio_files_upload_once UNIQUE REFERENCES audio_uploads (id) ON DELETE RESTRICT,
    object_key        TEXT, -- in both buckets
    url               TEXT, -- at the Source, for what is streamed
    sha256            TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    bytes             BIGINT NOT NULL CHECK (bytes > 0),
    duration_ms       INTEGER NOT NULL CHECK (duration_ms > 0),
    loudness_lufs     DOUBLE PRECISION NOT NULL,
    true_peak_db      DOUBLE PRECISION NOT NULL,
    bit_rate          INTEGER NOT NULL,
    sample_rate       INTEGER NOT NULL,
    channels          SMALLINT NOT NULL,
    silence_start_ms  INTEGER NOT NULL,
    silence_end_ms    INTEGER NOT NULL,
    silence_inside_ms INTEGER NOT NULL,
    full_scale_samples INTEGER NOT NULL,
    noise_db          DOUBLE PRECISION NOT NULL,
    abrupt_end        BOOLEAN NOT NULL,
    tag_bytes         INTEGER NOT NULL,
    stray_bytes       INTEGER NOT NULL,
    findings          TEXT[] NOT NULL, -- of platform/media, which staff clear (ADM-20)
    text_version_id   UUID REFERENCES text_versions (id) ON DELETE RESTRICT,
    evidence          TEXT NOT NULL,
    evidence_note     TEXT NOT NULL,
    text_sha256       TEXT NOT NULL,
    is_current        BOOLEAN NOT NULL,
    superseded_at     TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT audio_files_of_the_kind FOREIGN KEY (reciter_id, kind) REFERENCES reciters (id, kind) ON DELETE RESTRICT,
    CONSTRAINT audio_files_place CHECK (ayah_from BETWEEN 0 AND ayah_to),
    CONSTRAINT audio_files_hosted CHECK (kind <> 'hosted' OR (url IS NULL AND upload_id IS NOT NULL AND object_key IS NOT NULL
        AND object_key = 'audio/' || reciter_id || '/' || sha256 || '.mp3')),
    CONSTRAINT audio_files_streamed CHECK (kind <> 'streamed' OR (object_key IS NULL AND upload_id IS NULL AND url IS NOT NULL
        AND url ~ '^https://[^[:space:]/?#@]+/[^[:space:]]*$')),
    CONSTRAINT audio_files_current CHECK (is_current = (superseded_at IS NULL))
);
-- ADM-10, REC-10: recordings of two texts stand beside each other, two of the same do not.
CREATE UNIQUE INDEX audio_files_one_is_current ON audio_files (reciter_id, surah_id, ayah_from, ayah_to, text_sha256) WHERE is_current;
CREATE INDEX idx_audio_files_place ON audio_files (reciter_id, surah_id, ayah_from);
CREATE INDEX idx_audio_files_file ON audio_files (reciter_id, sha256);
CREATE INDEX idx_audio_files_text ON audio_files (text_version_id);

-- That a human read it (SRC-6): the letter of the publisher, or what the narrator signed,
-- with some of the raw takes. Never deleted, only withdrawn.
CREATE TABLE voice_confirmations (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reciter_id       UUID NOT NULL,
    commissioned     BOOLEAN NOT NULL,
    confirmed_by     TEXT NOT NULL CONSTRAINT voice_confirmations_confirmed_by CHECK (is_visible(confirmed_by)),
    confirmed_on     DATE NOT NULL,
    -- As for permission_records.
    document_key     TEXT NOT NULL,
    document_name    TEXT NOT NULL CONSTRAINT voice_confirmations_document_name CHECK (is_visible(document_name)),
    document_type    TEXT NOT NULL,
    document_bytes   BIGINT NOT NULL CHECK (document_bytes > 0),
    document_sha256  TEXT NOT NULL CHECK (document_sha256 ~ '^[0-9a-f]{64}$'),
    take_keys        TEXT[] NOT NULL,
    created_by       UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    withdrawn_at     TIMESTAMPTZ,
    withdrawn_reason TEXT NOT NULL DEFAULT '',
    withdrawn_by     UUID REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT voice_confirmations_of_the_kind FOREIGN KEY (reciter_id, commissioned) REFERENCES reciters (id, commissioned) ON DELETE RESTRICT,
    CONSTRAINT voice_confirmations_takes CHECK (commissioned = (cardinality(take_keys) > 0)),
    CONSTRAINT voice_confirmations_withdrawal_has_a_reason CHECK (withdrawn_at IS NULL OR is_visible(withdrawn_reason))
);
CREATE INDEX idx_voice_confirmations_reciter_id ON voice_confirmations (reciter_id);

-- Somebody listened to a whole Surah against its text (SRC-15, S64). It holds for exactly
-- the files that were there.
CREATE TABLE listening_checks (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reciter_id          UUID NOT NULL REFERENCES reciters (id) ON DELETE RESTRICT,
    surah_id            SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    text_version_id     UUID REFERENCES text_versions (id) ON DELETE RESTRICT, -- none for Arabic
    listened_by         TEXT NOT NULL CONSTRAINT listening_checks_listened_by CHECK (is_visible(listened_by)), -- S6
    is_not_the_narrator BOOLEAN NOT NULL CONSTRAINT listening_checks_by_another CHECK (is_not_the_narrator),
    listened_to_all     BOOLEAN NOT NULL CONSTRAINT listening_checks_whole CHECK (listened_to_all),
    files_sha256        TEXT NOT NULL,
    created_by          UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at            TIMESTAMPTZ, -- by another file, another way of reading, or a narrator of that name
    withdrawn_at        TIMESTAMPTZ,
    withdrawn_reason    TEXT NOT NULL DEFAULT '',
    withdrawn_by        UUID REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT listening_checks_withdrawal_has_a_reason CHECK (withdrawn_at IS NULL OR is_visible(withdrawn_reason))
);
CREATE INDEX idx_listening_checks_place ON listening_checks (reciter_id, surah_id);
CREATE INDEX idx_listening_checks_text ON listening_checks (text_version_id);

-- The fingerprint of nothing: a passage with only added words, for a voice that leaves them out.
CREATE FUNCTION is_read(p_text_sha256 TEXT) RETURNS BOOLEAN LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT p_text_sha256 <> encode(sha256(''::BYTEA), 'hex')
$$;

-- What somebody reads who also reads the notes (S87): the fingerprint of the words, a NUL and
-- the notes as received. Where there is no note, or nothing is read, that of the words stays.
CREATE FUNCTION with_notes_sha256(p_text_sha256 TEXT, p_notes_raw TEXT) RETURNS TEXT LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT CASE WHEN p_notes_raw = '' OR NOT is_read(p_text_sha256) THEN p_text_sha256
        ELSE encode(sha256(convert_to(p_text_sha256, 'UTF8') || '\x00'::BYTEA || convert_to(p_notes_raw, 'UTF8')), 'hex') END
$$;

-- What one file has to cover, each: the passages of a text in a Surah with the fingerprint of
-- what this Reciter reads there. **The one place that says which fingerprint that is**
-- (contracts 4). For Arabic the version is NULL. Ayah 0 is the Bismillah: for Arabic the
-- Surah's own, for a translation its passage 1:1 if it stands alone there, and none in 1 and 9.
-- The last two are apart so that each finds its segments by their key.
CREATE FUNCTION reciter_passages(p_reciter UUID, p_version UUID, p_surah SMALLINT)
RETURNS TABLE (ayah_from SMALLINT, ayah_to SMALLINT, text_sha256 TEXT) LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT a.number, a.number, a.sha256
    FROM reciters r JOIN ayahs a ON a.surah_id = p_surah
    WHERE r.id = p_reciter AND r.edition_id IS NULL AND p_version IS NULL
    UNION ALL
    SELECT 0::SMALLINT, 0::SMALLINT, encode(sha256(convert_to(s.bismillah, 'UTF8')), 'hex')
    FROM reciters r JOIN surahs s ON s.id = p_surah
    WHERE r.id = p_reciter AND r.edition_id IS NULL AND p_version IS NULL AND s.bismillah IS NOT NULL
    UNION ALL
    SELECT g.ayah_from, g.ayah_to, with_notes_sha256(CASE WHEN r.reads_added THEN g.spoken_sha256 ELSE g.spoken_without_added_sha256 END,
        CASE WHEN r.reads_notes THEN g.notes_raw ELSE '' END)
    FROM reciters r
    JOIN text_versions v ON v.id = p_version AND v.edition_id = r.edition_id AND v.passed_at IS NOT NULL AND v.state <> 'refused'
    JOIN segments g ON g.text_version_id = v.id AND g.surah_id = p_surah
    WHERE r.id = p_reciter
    UNION ALL
    SELECT 0::SMALLINT, 0::SMALLINT, with_notes_sha256(CASE WHEN r.reads_added THEN g.spoken_sha256 ELSE g.spoken_without_added_sha256 END,
        CASE WHEN r.reads_notes THEN g.notes_raw ELSE '' END)
    FROM reciters r
    JOIN text_versions v ON v.id = p_version AND v.edition_id = r.edition_id AND v.passed_at IS NOT NULL AND v.state <> 'refused'
    JOIN segments g ON g.text_version_id = v.id AND g.surah_id = 1 AND g.ayah_from = 1 AND g.ayah_to = 1
    WHERE r.id = p_reciter AND r.reads_bismillah AND p_surah NOT IN (1, 9)
$$;

-- One fingerprint over all current files of a Surah for a text, or NULL while one is missing.
CREATE FUNCTION surah_files_sha256(p_reciter UUID, p_version UUID, p_surah SMALLINT) RETURNS TEXT LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT CASE WHEN bool_or(p.ayah_from > 0) AND bool_and(p.ayah_from = 0 OR f.id IS NOT NULL) THEN encode(sha256(convert_to(
        string_agg(p.ayah_from || '-' || p.ayah_to || ' ' || p.text_sha256 || ' ' || f.sha256, E'\n' ORDER BY p.ayah_from), 'UTF8')), 'hex') END
    FROM reciter_passages(p_reciter, p_version, p_surah) p
    LEFT JOIN audio_files f ON f.reciter_id = p_reciter AND f.surah_id = p_surah AND f.is_current
        AND (f.ayah_from, f.ayah_to, f.text_sha256) = (p.ayah_from, p.ayah_to, p.text_sha256)
$$;

-- The checks with the answer whether they still hold: asked anew each time, whatever the row says.
CREATE VIEW listening_check_list AS
SELECT c.*, (c.ended_at IS NULL AND c.withdrawn_at IS NULL
    AND c.files_sha256 IS NOT DISTINCT FROM surah_files_sha256(c.reciter_id, c.text_version_id, c.surah_id))::BOOLEAN AS holds
FROM listening_checks c;

-- The Reciters that a purge of a Source takes with it, whoever recorded them (contracts 3).
CREATE FUNCTION reciters_of_source(p_source UUID) RETURNS SETOF UUID LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT r.id FROM reciters r LEFT JOIN editions e ON e.id = r.edition_id WHERE r.source_id = p_source OR e.source_id = p_source
$$;

-- +goose StatementBegin
CREATE FUNCTION is_reciter_purged_now(p_reciter UUID) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT FROM sources s WHERE s.id::TEXT = current_setting('qp.purging', TRUE)
        AND s.state IN ('refused', 'withdrawn') AND p_reciter IN (SELECT reciters_of_source(s.id)))
$$;

-- Whether some Surah of a Reciter has all its files, for whichever text.
CREATE FUNCTION has_whole_surah(p_reciter UUID) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT FROM (SELECT DISTINCT surah_id FROM audio_files WHERE reciter_id = p_reciter AND is_current) f
        CROSS JOIN (SELECT v.id FROM reciters r LEFT JOIN text_versions v ON v.edition_id = r.edition_id WHERE r.id = p_reciter) t
        WHERE surah_files_sha256(p_reciter, t.id, f.surah_id) IS NOT NULL)
$$;

CREATE FUNCTION keep_reciter() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    is_arabic BOOLEAN;
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'a Reciter is disabled and not deleted' USING ERRCODE = 'integrity_constraint_violation';
    ELSIF TG_OP = 'INSERT' THEN
        IF NEW.state <> 'draft' OR NEW.reading_fixed_at IS NOT NULL THEN
            RAISE EXCEPTION 'a Reciter begins as a draft' USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        NEW.read_since := NOW();
        SELECT tag = 'ar' INTO is_arabic FROM languages WHERE id = NEW.language_id;
        IF is_arabic AND NEW.edition_id IS NOT NULL THEN
            RAISE EXCEPTION 'Arabic is recited, and has no Edition' USING ERRCODE = 'check_violation', CONSTRAINT = 'reciters_arabic_has_no_edition';
        ELSIF NOT is_arabic AND NEW.edition_id IS NULL THEN
            RAISE EXCEPTION 'a translation is read from an Edition' USING ERRCODE = 'check_violation', CONSTRAINT = 'reciters_need_an_edition';
        ELSIF EXISTS (SELECT FROM editions e JOIN translators t ON t.id = e.translator_id WHERE e.id = NEW.edition_id AND t.language_id <> NEW.language_id) THEN
            RAISE EXCEPTION 'this Edition is in another Language' USING ERRCODE = 'check_violation', CONSTRAINT = 'reciters_edition_of_the_language';
        END IF;
        RETURN NEW;
    END IF;
    IF (OLD.id, OLD.slug, OLD.language_id, OLD.source_id, OLD.edition_id, OLD.kind, OLD.commissioned, OLD.style, OLD.riwayah, OLD.read_by_a_man, OLD.created_at)
            IS DISTINCT FROM (NEW.id, NEW.slug, NEW.language_id, NEW.source_id, NEW.edition_id, NEW.kind, NEW.commissioned, NEW.style, NEW.riwayah, NEW.read_by_a_man, NEW.created_at)
        OR (OLD.reading_fixed_at IS NOT NULL AND NEW.reading_fixed_at IS DISTINCT FROM OLD.reading_fixed_at) THEN
        RAISE EXCEPTION 'what a Reciter is never changes' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    NEW.read_since := OLD.read_since;
    -- Whether all else that publishing needs is there, the program looks at (REC-8).
    IF OLD.state <> NEW.state AND (OLD.state = 'disabled' AND NEW.state <> 'draft' OR NEW.state = 'published' AND (NEW.reading_fixed_at IS NULL
            OR NOT EXISTS (SELECT FROM voice_confirmations WHERE reciter_id = NEW.id AND withdrawn_at IS NULL))) THEN
        RAISE EXCEPTION 'a Reciter does not go from % to % like this', OLD.state, NEW.state USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD.reading_fixed_at IS NULL AND NEW.reading_fixed_at IS NOT NULL AND NOT has_whole_surah(NEW.id) THEN
        RAISE EXCEPTION 'no Surah of this Reciter is whole, so none was published' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF (OLD.reads_added, OLD.reads_notes, OLD.reads_bismillah) IS DISTINCT FROM (NEW.reads_added, NEW.reads_notes, NEW.reads_bismillah) THEN
        IF OLD.reading_fixed_at IS NOT NULL THEN
            RAISE EXCEPTION 'a Surah of this Reciter was published' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'reciters_reading_is_fixed';
        END IF;
        -- What was read in the old way is let go first, or it would count as read in the new one.
        IF EXISTS (SELECT FROM audio_files WHERE reciter_id = NEW.id AND is_current)
            OR EXISTS (SELECT FROM audio_uploads WHERE reciter_id = NEW.id AND state IN ('storing', 'waiting', 'measured')) THEN
            RAISE EXCEPTION 'this Reciter has files that were read in another way' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'reciters_reading_has_files';
        END IF;
        NEW.read_since := NOW();
    END IF;
    RETURN NEW;
END
$$;

-- What a program has measured of a file. It names the file, too, so that no measure gets to another one.
CREATE FUNCTION is_measure(p JSONB, p_sha256 TEXT, p_bytes BIGINT) RETURNS BOOLEAN LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT COALESCE((SELECT m.sha256 = p_sha256 AND m.bytes = p_bytes AND m.duration_ms > 0 AND m.bit_rate BETWEEN 1000 AND 400000 AND m.sample_rate BETWEEN 8000 AND 48000
            AND m.channels IN (1, 2) AND LEAST(m.silence_start_ms, m.silence_end_ms, m.silence_inside_ms, m.full_scale_samples, m.tag_bytes, m.stray_bytes) >= 0
            AND GREATEST(m.silence_start_ms, m.silence_end_ms, m.silence_inside_ms) <= m.duration_ms AND m.tag_bytes + m.stray_bytes < m.bytes
            AND num_nulls(m.loudness_lufs, m.true_peak_db, m.noise_db, m.abrupt_end, m.findings, m.silence_start_ms, m.silence_end_ms, m.silence_inside_ms,
                m.full_scale_samples, m.tag_bytes, m.stray_bytes) = 0
        FROM jsonb_to_record(p) AS m (sha256 TEXT, bytes BIGINT, duration_ms BIGINT, bit_rate INTEGER, sample_rate INTEGER, channels INTEGER, silence_start_ms BIGINT,
            silence_end_ms BIGINT, silence_inside_ms BIGINT, full_scale_samples BIGINT, tag_bytes BIGINT, stray_bytes BIGINT, loudness_lufs DOUBLE PRECISION,
            true_peak_db DOUBLE PRECISION, noise_db DOUBLE PRECISION, abrupt_end BOOLEAN, findings TEXT[])), FALSE)
$$;

CREATE FUNCTION keep_audio_upload() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    r reciters;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF is_reciter_purged_now(OLD.reciter_id) THEN
            RETURN OLD;
        END IF;
        RAISE EXCEPTION 'an upload is not deleted' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF TG_OP = 'INSERT' THEN
        SELECT * INTO r FROM reciters WHERE id = NEW.reciter_id;
        IF NEW.state <> 'storing' OR NEW.measures IS NOT NULL OR r.kind <> 'hosted' OR r.state = 'disabled' OR (NEW.evidence = 'own_recording' AND NOT r.commissioned) THEN
            RAISE EXCEPTION 'this Reciter takes no such upload' USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        IF NOT is_read(NEW.text_sha256) OR NOT EXISTS (SELECT FROM reciter_passages(NEW.reciter_id, NEW.text_version_id, NEW.surah_id) p
            WHERE (p.ayah_from, p.ayah_to, p.text_sha256) = (NEW.ayah_from, NEW.ayah_to, NEW.text_sha256)) THEN
            RAISE EXCEPTION '%:%-% is no passage of the text that was read', NEW.surah_id, NEW.ayah_from, NEW.ayah_to
                USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'audio_uploads_are_passages';
        END IF;
        RETURN NEW;
    END IF;
    IF (OLD.id, OLD.number, OLD.batch_id, OLD.reciter_id, OLD.surah_id, OLD.ayah_from, OLD.ayah_to, OLD.object_key, OLD.bytes, OLD.sha256,
            OLD.text_version_id, OLD.evidence, OLD.evidence_note, OLD.recorded_on, OLD.text_sha256, OLD.created_at)
        IS DISTINCT FROM (NEW.id, NEW.number, NEW.batch_id, NEW.reciter_id, NEW.surah_id, NEW.ayah_from, NEW.ayah_to, NEW.object_key, NEW.bytes, NEW.sha256,
            NEW.text_version_id, NEW.evidence, NEW.evidence_note, NEW.recorded_on, NEW.text_sha256, NEW.created_at)
        OR (NEW.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by)
        OR (OLD.measures IS DISTINCT FROM NEW.measures AND ((OLD.state, NEW.state) <> ('waiting', 'measured') OR NOT is_measure(NEW.measures, NEW.sha256, NEW.bytes)))
        OR (OLD.finished_at IS NOT NULL AND (OLD.finished_at, OLD.problem_code, OLD.problem) IS DISTINCT FROM (NEW.finished_at, NEW.problem_code, NEW.problem))
        OR (OLD.let_go_at IS NOT NULL AND NEW.let_go_at IS DISTINCT FROM OLD.let_go_at) THEN
        RAISE EXCEPTION 'what an upload is never changes' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD.state <> NEW.state AND (OLD.state, NEW.state) NOT IN (
        ('storing', 'waiting'), ('waiting', 'measured'), ('measured', 'accepted'),
        ('storing', 'refused'), ('waiting', 'refused'), ('measured', 'refused'),
        ('storing', 'discarded'), ('waiting', 'discarded'), ('measured', 'discarded')
    ) THEN
        RAISE EXCEPTION 'an upload does not go from % to %', OLD.state, NEW.state USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    -- A zip is taken whole or not at all (ADM-9).
    IF OLD.state <> NEW.state AND NEW.state = 'accepted' AND (NOT EXISTS (SELECT FROM audio_files WHERE upload_id = NEW.id)
        OR EXISTS (SELECT FROM audio_uploads WHERE batch_id = NEW.batch_id AND state NOT IN ('measured', 'accepted'))) THEN
        RAISE EXCEPTION 'an upload is accepted together with its file and with all of its batch' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

CREATE FUNCTION keep_audio_file() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    u audio_uploads;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF is_reciter_purged_now(OLD.reciter_id) THEN
            RETURN OLD;
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.is_current AND NOT NEW.is_current AND NEW.superseded_at = NOW() THEN
            OLD.is_current := FALSE;
            OLD.superseded_at := NEW.superseded_at;
        END IF;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    ELSIF NEW.superseded_at <> NOW() THEN
        NULL;
    ELSIF NEW.kind = 'hosted' THEN
        SELECT * INTO u FROM audio_uploads WHERE id = NEW.upload_id;
        IF u.state = 'measured' AND (NEW.reciter_id, NEW.surah_id, NEW.ayah_from, NEW.ayah_to, NEW.object_key, NEW.sha256, NEW.bytes, NEW.text_version_id, NEW.evidence, NEW.evidence_note, NEW.text_sha256)
            IS NOT DISTINCT FROM (u.reciter_id, u.surah_id, u.ayah_from, u.ayah_to, u.object_key, u.sha256, u.bytes, u.text_version_id, u.evidence, u.evidence_note, u.text_sha256)
            AND to_jsonb(NEW) @> u.measures AND to_jsonb(NEW.findings) = u.measures -> 'findings' THEN
            RETURN NEW;
        END IF;
    ELSIF EXISTS (SELECT FROM reciter_passages(NEW.reciter_id, NEW.text_version_id, NEW.surah_id) p
        WHERE (p.ayah_from, p.ayah_to, p.text_sha256) = (NEW.ayah_from, NEW.ayah_to, NEW.text_sha256)) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION '% of an audio file is refused: it is what was uploaded, and never changes', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END
$$;

-- At the end of the transaction: a file only steps back for another one at its place, or since
-- its Reciter reads in another way from this very moment on.
CREATE FUNCTION fill_the_place() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT FROM audio_files f WHERE f.is_current
            AND (f.reciter_id, f.surah_id, f.ayah_from, f.ayah_to, f.text_sha256) = (NEW.reciter_id, NEW.surah_id, NEW.ayah_from, NEW.ayah_to, NEW.text_sha256))
        OR EXISTS (SELECT FROM reciters r WHERE r.id = NEW.reciter_id AND r.read_since = NEW.superseded_at) THEN
        RETURN NULL;
    END IF;
    RAISE EXCEPTION 'nothing takes the place of the file for %:%-%', NEW.surah_id, NEW.ayah_from, NEW.ayah_to USING ERRCODE = 'integrity_constraint_violation';
END
$$;

CREATE FUNCTION keep_listening_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.ended_at IS NULL AND NEW.withdrawn_at IS NULL AND NEW.files_sha256 = surah_files_sha256(NEW.reciter_id, NEW.text_version_id, NEW.surah_id) THEN
            RETURN NEW;
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        IF is_reciter_purged_now(OLD.reciter_id) THEN
            RETURN OLD;
        END IF;
    ELSE
        IF OLD.ended_at IS NULL THEN OLD.ended_at := NEW.ended_at; END IF;
        IF OLD.withdrawn_at IS NULL AND NEW.withdrawn_at IS NOT NULL THEN
            OLD.withdrawn_at := NEW.withdrawn_at;
            OLD.withdrawn_reason := NEW.withdrawn_reason;
            OLD.withdrawn_by := NEW.withdrawn_by;
        END IF;
        IF NEW.created_by IS NULL THEN OLD.created_by := NULL; END IF;
        IF NEW.withdrawn_by IS NULL THEN OLD.withdrawn_by := NULL; END IF;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION '% of a listening check is refused: it is about the files that are there, and is withdrawn or ends', TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END
$$;
-- +goose StatementEnd

CREATE TRIGGER reciters_keep_what_they_are BEFORE INSERT OR UPDATE OR DELETE ON reciters FOR EACH ROW EXECUTE FUNCTION keep_reciter();
CREATE TRIGGER reciters_are_not_emptied BEFORE TRUNCATE ON reciters FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER audio_uploads_keep_what_they_are BEFORE INSERT OR UPDATE OR DELETE ON audio_uploads FOR EACH ROW EXECUTE FUNCTION keep_audio_upload();
CREATE TRIGGER audio_uploads_are_not_emptied BEFORE TRUNCATE ON audio_uploads FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER audio_files_are_only_added BEFORE INSERT OR UPDATE OR DELETE ON audio_files FOR EACH ROW EXECUTE FUNCTION keep_audio_file();
CREATE CONSTRAINT TRIGGER audio_files_leave_no_place_empty AFTER UPDATE ON audio_files DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN (OLD.is_current AND NOT NEW.is_current) EXECUTE FUNCTION fill_the_place();
CREATE TRIGGER audio_files_are_not_emptied BEFORE TRUNCATE ON audio_files FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER voice_confirmations_are_only_added BEFORE UPDATE OR DELETE ON voice_confirmations FOR EACH ROW EXECUTE FUNCTION refuse_change_of_permission();
CREATE TRIGGER voice_confirmations_are_not_emptied BEFORE TRUNCATE ON voice_confirmations FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER listening_checks_are_only_added BEFORE INSERT OR UPDATE OR DELETE ON listening_checks FOR EACH ROW EXECUTE FUNCTION keep_listening_check();
CREATE TRIGGER listening_checks_are_not_emptied BEFORE TRUNCATE ON listening_checks FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- What the catalog has waited for: permissions and blocks that name a Reciter.
ALTER TABLE permission_scope ADD CONSTRAINT permission_scope_reciter_of_the_source
    FOREIGN KEY (reciter_id, source_id) REFERENCES reciters (id, source_id) ON DELETE RESTRICT;
ALTER TABLE country_blocks ADD CONSTRAINT country_blocks_reciter_id_fkey FOREIGN KEY (reciter_id) REFERENCES reciters (id) ON DELETE RESTRICT;

-- As before, and with the Reciters that a record names.
CREATE OR REPLACE VIEW permission_record_list AS
SELECT r.*, n.id AS followed_by_id,
    (CASE
        WHEN r.withdrawn_at IS NOT NULL THEN 'withdrawn'
        WHEN n.valid_from <= catalog_today() THEN 'replaced'
        WHEN r.valid_until < catalog_today() THEN 'ended'
        WHEN r.valid_from > catalog_today() THEN 'not_yet'
        ELSE 'in_force'
    END)::TEXT AS status,
    (e.last_day - catalog_today())::INTEGER AS days_left, -- NULL when nothing ends with it
    COALESCE(e.ending, '[]')::JSONB AS ending,
    ARRAY (SELECT s.edition_id FROM permission_scope s WHERE s.record_id = r.id AND s.edition_id IS NOT NULL ORDER BY 1)::UUID[] AS edition_ids,
    ARRAY (SELECT s.reciter_id FROM permission_scope s WHERE s.record_id = r.id AND s.reciter_id IS NOT NULL ORDER BY 1)::UUID[] AS reciter_ids
FROM permission_records r
LEFT JOIN permission_records n ON n.follows_id = r.id
LEFT JOIN LATERAL (
    SELECT MIN(p.last_day) AS last_day, jsonb_agg(jsonb_build_object('use', p.use, 'edition_id', p.edition_id, 'reciter_id', p.reciter_id,
        'countries', p.countries) ORDER BY p.use, p.edition_id, p.reciter_id) AS ending
    FROM (
        SELECT last_day, use, edition_id, reciter_id, COALESCE(array_agg(country ORDER BY country) FILTER (WHERE country IS NOT NULL), '{}') AS countries
        FROM permission_ending WHERE record_id = r.id
        GROUP BY last_day, use, edition_id, reciter_id
    ) p
) e ON TRUE;

-- +goose Down
DROP VIEW permission_record_list;
CREATE VIEW permission_record_list AS
SELECT r.*, n.id AS followed_by_id,
    (CASE
        WHEN r.withdrawn_at IS NOT NULL THEN 'withdrawn'
        WHEN n.valid_from <= catalog_today() THEN 'replaced'
        WHEN r.valid_until < catalog_today() THEN 'ended'
        WHEN r.valid_from > catalog_today() THEN 'not_yet'
        ELSE 'in_force'
    END)::TEXT AS status,
    (e.last_day - catalog_today())::INTEGER AS days_left,
    COALESCE(e.ending, '[]')::JSONB AS ending,
    ARRAY (SELECT s.edition_id FROM permission_scope s WHERE s.record_id = r.id AND s.edition_id IS NOT NULL ORDER BY 1)::UUID[] AS edition_ids
FROM permission_records r
LEFT JOIN permission_records n ON n.follows_id = r.id
LEFT JOIN LATERAL (
    SELECT MIN(p.last_day) AS last_day, jsonb_agg(jsonb_build_object('use', p.use, 'edition_id', p.edition_id, 'reciter_id', p.reciter_id,
        'countries', p.countries) ORDER BY p.use, p.edition_id, p.reciter_id) AS ending
    FROM (
        SELECT last_day, use, edition_id, reciter_id, COALESCE(array_agg(country ORDER BY country) FILTER (WHERE country IS NOT NULL), '{}') AS countries
        FROM permission_ending WHERE record_id = r.id
        GROUP BY last_day, use, edition_id, reciter_id
    ) p
) e ON TRUE;
ALTER TABLE permission_scope DROP CONSTRAINT permission_scope_reciter_of_the_source;
ALTER TABLE country_blocks DROP CONSTRAINT country_blocks_reciter_id_fkey;
DROP VIEW listening_check_list;
DROP TABLE listening_checks, voice_confirmations, audio_files, audio_uploads, reciters;
DROP FUNCTION keep_listening_check();
DROP FUNCTION fill_the_place();
DROP FUNCTION keep_audio_file();
DROP FUNCTION keep_audio_upload();
DROP FUNCTION is_measure(JSONB, TEXT, BIGINT);
DROP FUNCTION keep_reciter();
DROP FUNCTION has_whole_surah(UUID);
DROP FUNCTION is_reciter_purged_now(UUID);
DROP FUNCTION reciters_of_source(UUID);
DROP FUNCTION surah_files_sha256(UUID, UUID, SMALLINT);
DROP FUNCTION reciter_passages(UUID, UUID, SMALLINT);
DROP FUNCTION with_notes_sha256(TEXT, TEXT);
DROP FUNCTION is_read(TEXT);
