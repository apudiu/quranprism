-- +goose Up
-- The texts of the Editions, as their publishers wrote them (docs/prd/translation.md, ADR
-- 0002). Nobody changes a letter of them: neither staff, nor a script, nor our own program.
-- What the program is trusted to do right, the constraints here look at once more.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- One file of a publisher, and what became of it (TRA-10).
--
--   importing -> checking -> building -> draft -> published <-> withdrawn
--
-- importing: the file waits to be read. checking: persons answer what is unclear. building:
-- everything is answered, and the segments wait to be made. From draft on they are there, and
-- persons compare them with the publisher's own page. In refused ends what cannot be used; the
-- same file may then come again.
CREATE TABLE text_versions (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id    UUID NOT NULL REFERENCES editions (id) ON DELETE RESTRICT,
    state         TEXT NOT NULL DEFAULT 'importing' CONSTRAINT text_versions_state
        CHECK (state IN ('importing', 'checking', 'building', 'draft', 'published', 'withdrawn', 'refused')),
    -- The original lies in the private bucket.
    file_key      TEXT NOT NULL,
    file_bytes    BIGINT NOT NULL CHECK (file_bytes > 0),
    file_sha256   TEXT NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
    mapping_key   TEXT NOT NULL DEFAULT '', -- how its Ayahs are counted, if not as ours (TRA-13)
    retrieved_on  DATE NOT NULL, -- when we got it from the publisher
    -- As the publisher says it, in the file or beside it. The newest is the one released last.
    version       TEXT NOT NULL,
    released_at   TIMESTAMPTZ,
    format        TEXT NOT NULL DEFAULT '',
    about         JSONB NOT NULL DEFAULT '{}', -- what the file says of itself
    rules         SMALLINT NOT NULL DEFAULT 0, -- by which it was read and made, and is checked each night
    rows_sha256   TEXT NOT NULL DEFAULT '', -- over all texts and notes, whatever kind of file they came in
    problems      JSONB NOT NULL DEFAULT '[]', -- why the file cannot be used
    problem_count INTEGER NOT NULL DEFAULT 0,
    segment_count INTEGER NOT NULL DEFAULT 0,
    segments_sha256 TEXT NOT NULL DEFAULT '', -- over the fingerprints of all segments
    passed_at     TIMESTAMPTZ, -- the import check
    reason        TEXT NOT NULL DEFAULT '', -- why it was refused or withdrawn
    decided_by    UUID REFERENCES users (id) ON DELETE SET NULL, -- who published, refused or withdrew it last
    decided_at    TIMESTAMPTZ,
    checked_at    TIMESTAMPTZ, -- when all fingerprints were right the last time
    created_by    UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT text_versions_reason CHECK (state NOT IN ('refused', 'withdrawn') OR is_visible(reason)),
    CONSTRAINT text_versions_are_dated CHECK (state IN ('importing', 'refused') OR (is_visible(version) AND released_at IS NOT NULL AND rules > 0)),
    CONSTRAINT text_versions_passed CHECK ((state IN ('draft', 'published', 'withdrawn')) <= (passed_at IS NOT NULL AND segment_count > 0))
);
-- The same file again changes nothing (ADM-5).
CREATE UNIQUE INDEX text_versions_file_once ON text_versions (edition_id, file_sha256) WHERE state <> 'refused';

-- What a person has to answer before the text can be published, one row for each question
-- (ADM-17). The answers stay with the version.
CREATE TABLE import_checks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    text_version_id UUID NOT NULL REFERENCES text_versions (id) ON DELETE RESTRICT,
    position        INTEGER NOT NULL, -- in the order of the text
    kind            TEXT NOT NULL,
    pattern         TEXT NOT NULL,
    surah_id        SMALLINT, -- none: it is about the whole file
    ayah_from       SMALLINT,
    ayah_to         SMALLINT,
    details         JSONB NOT NULL,
    answer          JSONB,
    reason          TEXT NOT NULL DEFAULT '',
    answered_by     UUID REFERENCES users (id) ON DELETE SET NULL,
    answered_at     TIMESTAMPTZ,
    CONSTRAINT import_checks_once UNIQUE (text_version_id, position),
    CONSTRAINT import_checks_reason CHECK (answer IS NULL OR (is_visible(reason) AND answered_at IS NOT NULL))
);

CREATE FUNCTION runs_text(p_runs JSONB) RETURNS TEXT LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT COALESCE(string_agg(r ->> 's', '' ORDER BY n), '') FROM jsonb_array_elements(p_runs) WITH ORDINALITY t (r, n)
$$;

-- What a translator wrote for one Ayah, or for several that they joined (TRA-4).
CREATE TABLE segments (
    text_version_id UUID NOT NULL REFERENCES text_versions (id) ON DELETE RESTRICT,
    surah_id        SMALLINT NOT NULL,
    ayah_from       SMALLINT NOT NULL,
    ayah_to         SMALLINT NOT NULL,
    raw             TEXT NOT NULL CHECK (is_visible(raw)), -- as received, to the last byte
    notes_raw       TEXT NOT NULL, -- and so are the notes
    runs            JSONB NOT NULL, -- [{k, s}]: the pieces of raw
    notes           JSONB NOT NULL, -- [{marker, text}]: cut out of notes_raw
    spoken          TEXT NOT NULL CHECK (is_visible(spoken)),
    raw_sha256                  TEXT NOT NULL,
    spoken_sha256               TEXT NOT NULL,
    spoken_without_added_sha256 TEXT NOT NULL CHECK (spoken_without_added_sha256 ~ '^[0-9a-f]{64}$'),
    PRIMARY KEY (text_version_id, surah_id, ayah_from),
    FOREIGN KEY (surah_id, ayah_from) REFERENCES ayahs (surah_id, number) ON DELETE RESTRICT,
    FOREIGN KEY (surah_id, ayah_to) REFERENCES ayahs (surah_id, number) ON DELETE RESTRICT,
    CONSTRAINT segments_in_order CHECK (ayah_from <= ayah_to),
    CONSTRAINT segments_do_not_overlap EXCLUDE USING gist (text_version_id WITH =, surah_id WITH =, int4range(ayah_from, ayah_to, '[]') WITH &&),
    CONSTRAINT segments_runs_are_the_text CHECK (runs_text(runs) = raw),
    -- The NUL between the two can be in neither, so no word can move from one to the other.
    CONSTRAINT segments_raw_sha256 CHECK (raw_sha256 = encode(sha256(convert_to(raw, 'UTF8') || '\x00'::BYTEA || convert_to(notes_raw, 'UTF8')), 'hex')),
    CONSTRAINT segments_spoken_sha256 CHECK (spoken_sha256 = encode(sha256(convert_to(spoken, 'UTF8')), 'hex'))
);

-- S81: before a text goes public, a person compares each Surah with the publisher's own page
-- or book. A program cannot see that a line was lost and the others moved up, or that two
-- neighbours changed places. One row for each Surah, from the moment the segments are there.
CREATE TABLE surah_comparisons (
    text_version_id UUID NOT NULL REFERENCES text_versions (id) ON DELETE RESTRICT,
    surah_id        SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    ayahs           SMALLINT[] NOT NULL CHECK (cardinality(ayahs) >= 3), -- those to look at, some of them drawn by chance
    verdict         TEXT CHECK (verdict IN ('same', 'not_same')),
    compared_with   TEXT NOT NULL DEFAULT '',
    compared_by     UUID REFERENCES users (id) ON DELETE SET NULL,
    compared_at     TIMESTAMPTZ,
    same_as         UUID REFERENCES text_versions (id) ON DELETE RESTRICT, -- the version whose words a person compared, if not this one
    PRIMARY KEY (text_version_id, surah_id),
    CONSTRAINT surah_comparisons_say_with_what CHECK (verdict IS NULL OR (is_visible(compared_with) AND compared_at IS NOT NULL))
);

-- +goose StatementBegin
-- The one way past these rules is the purge of a Source that declined or was withdrawn
-- (SRC-19). It says which one, for its own transaction.
CREATE FUNCTION is_purged_now(p_edition UUID) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT FROM editions e JOIN sources s ON s.id = e.source_id
        WHERE e.id = p_edition AND s.state IN ('refused', 'withdrawn') AND s.id::TEXT = current_setting('qp.purging', TRUE))
$$;

CREATE FUNCTION keep_text_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.state <> 'importing' OR NEW.passed_at IS NOT NULL OR NEW.segment_count <> 0 THEN
            RAISE EXCEPTION 'a text version begins as a file that waits to be read' USING ERRCODE = 'integrity_constraint_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' THEN
        IF is_purged_now(OLD.edition_id) THEN
            RETURN OLD;
        END IF;
        RAISE EXCEPTION 'a text version is not deleted' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF (OLD.id, OLD.edition_id, OLD.file_key, OLD.file_bytes, OLD.file_sha256, OLD.mapping_key, OLD.retrieved_on, OLD.created_at)
            IS DISTINCT FROM (NEW.id, NEW.edition_id, NEW.file_key, NEW.file_bytes, NEW.file_sha256, NEW.mapping_key, NEW.retrieved_on, NEW.created_at)
        OR (NEW.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by)
        -- What the file says is written when it is read, and what was made of it when that is done.
        OR (OLD.state <> 'importing' AND (OLD.version, OLD.released_at, OLD.format, OLD.about, OLD.rules, OLD.rows_sha256)
            IS DISTINCT FROM (NEW.version, NEW.released_at, NEW.format, NEW.about, NEW.rules, NEW.rows_sha256))
        OR (NOT (OLD.state = 'building' AND NEW.state = 'draft') AND (OLD.segment_count, OLD.segments_sha256, OLD.passed_at)
            IS DISTINCT FROM (NEW.segment_count, NEW.segments_sha256, NEW.passed_at)) THEN
        RAISE EXCEPTION 'what a text version is never changes' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD.state <> NEW.state AND (OLD.state, NEW.state) NOT IN (
        ('importing', 'checking'), ('importing', 'building'), ('checking', 'building'), ('building', 'draft'),
        ('draft', 'published'), ('draft', 'withdrawn'), ('published', 'withdrawn'), ('withdrawn', 'published'),
        ('importing', 'refused'), ('checking', 'refused'), ('building', 'refused'), ('draft', 'refused'), ('withdrawn', 'refused')
    ) THEN
        RAISE EXCEPTION 'a text version does not go from % to %', OLD.state, NEW.state USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    -- Complete and answered, or it is neither a draft nor published (TRA-6, ADM-17). That no
    -- two segments overlap and all are Ayahs is certain, so the number says it.
    IF OLD.state <> NEW.state AND NEW.state IN ('building', 'draft', 'published')
        AND EXISTS (SELECT FROM import_checks WHERE text_version_id = NEW.id AND answer IS NULL) THEN
        RAISE EXCEPTION 'something about this text is not answered' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'text_versions_are_answered';
    END IF;
    IF OLD.state <> NEW.state AND NEW.state IN ('draft', 'published')
        AND (SELECT COALESCE(SUM(ayah_to - ayah_from + 1), 0) FROM segments WHERE text_version_id = NEW.id) <> (SELECT COUNT(*) FROM ayahs) THEN
        RAISE EXCEPTION 'this text does not cover every Ayah' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'text_versions_are_complete';
    END IF;
    IF OLD.state <> NEW.state AND NEW.state = 'published'
        AND (SELECT COUNT(*) FROM surah_comparisons WHERE text_version_id = NEW.id AND verdict = 'same') <> (SELECT COUNT(*) FROM surahs) THEN
        RAISE EXCEPTION 'nobody has compared every Surah of this text' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'text_versions_are_compared';
    END IF;
    RETURN NEW;
END
$$;

CREATE FUNCTION keep_surah_comparison() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v text_versions;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT * INTO v FROM text_versions WHERE id = NEW.text_version_id;
        -- Judged already is only what has the words of a version that somebody has judged.
        IF v.state = 'building' AND (NEW.verdict IS NULL AND NEW.same_as IS NULL OR NEW.verdict = 'same' AND EXISTS (
            SELECT FROM surah_comparisons c JOIN text_versions o ON o.id = c.text_version_id
            WHERE c.text_version_id = NEW.same_as AND c.surah_id = NEW.surah_id AND c.verdict = 'same' AND c.same_as IS NULL AND o.edition_id = v.edition_id)) THEN
            RETURN NEW;
        END IF;
    ELSE
        SELECT * INTO v FROM text_versions WHERE id = OLD.text_version_id;
        IF TG_OP = 'DELETE' THEN
            IF is_purged_now(v.edition_id) THEN
                RETURN OLD;
            END IF;
        ELSE
            IF v.state IN ('draft', 'withdrawn') AND NEW.verdict IS NOT NULL AND NEW.same_as IS NULL THEN
                OLD.verdict := NEW.verdict;
                OLD.compared_with := NEW.compared_with;
                OLD.compared_by := NEW.compared_by;
                OLD.compared_at := NEW.compared_at;
                OLD.same_as := NULL;
            ELSIF NEW.compared_by IS NULL THEN -- the person was deleted
                OLD.compared_by := NULL;
            END IF;
            IF NEW IS NOT DISTINCT FROM OLD THEN
                RETURN NEW;
            END IF;
        END IF;
    END IF;
    RAISE EXCEPTION '% of a comparison is refused now', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END
$$;

CREATE FUNCTION keep_segment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND EXISTS (SELECT FROM text_versions v WHERE v.id = OLD.text_version_id AND is_purged_now(v.edition_id)) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION '% of a text is refused: nobody changes what a translator wrote', TG_OP
        USING ERRCODE = 'integrity_constraint_violation';
END
$$;

CREATE FUNCTION refuse_later_segment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT FROM added a JOIN text_versions v ON v.id = a.text_version_id WHERE v.state <> 'building') THEN
        RAISE EXCEPTION 'a text gets its segments once' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
END
$$;

CREATE FUNCTION keep_import_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v text_versions;
BEGIN
    IF TG_OP = 'INSERT' THEN
        SELECT * INTO v FROM text_versions WHERE id = NEW.text_version_id;
        IF v.state = 'importing' AND NEW.answer IS NULL THEN
            RETURN NEW;
        END IF;
    ELSE
        SELECT * INTO v FROM text_versions WHERE id = OLD.text_version_id;
        IF TG_OP = 'DELETE' THEN
            IF is_purged_now(v.edition_id) THEN
                RETURN OLD;
            END IF;
        ELSE
            IF v.state = 'checking' THEN
                OLD.answer := NEW.answer;
                OLD.reason := NEW.reason;
                OLD.answered_at := NEW.answered_at;
                OLD.answered_by := NEW.answered_by;
            ELSIF NEW.answered_by IS NULL THEN -- the person was deleted
                OLD.answered_by := NULL;
            END IF;
            IF NEW IS NOT DISTINCT FROM OLD THEN
                RETURN NEW;
            END IF;
        END IF;
    END IF;
    RAISE EXCEPTION '% of an import check is refused now', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END
$$;
-- +goose StatementEnd

CREATE TRIGGER text_versions_keep_what_they_are BEFORE INSERT OR UPDATE OR DELETE ON text_versions FOR EACH ROW EXECUTE FUNCTION keep_text_version();
CREATE TRIGGER text_versions_are_not_emptied BEFORE TRUNCATE ON text_versions FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER segments_are_only_added BEFORE UPDATE OR DELETE ON segments FOR EACH ROW EXECUTE FUNCTION keep_segment();
CREATE TRIGGER segments_are_added_once AFTER INSERT ON segments REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION refuse_later_segment();
CREATE TRIGGER segments_are_not_emptied BEFORE TRUNCATE ON segments FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER import_checks_keep_what_they_are BEFORE INSERT OR UPDATE OR DELETE ON import_checks FOR EACH ROW EXECUTE FUNCTION keep_import_check();
CREATE TRIGGER import_checks_are_not_emptied BEFORE TRUNCATE ON import_checks FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER surah_comparisons_keep_what_they_are BEFORE INSERT OR UPDATE OR DELETE ON surah_comparisons FOR EACH ROW EXECUTE FUNCTION keep_surah_comparison();
CREATE TRIGGER surah_comparisons_are_not_emptied BEFORE TRUNCATE ON surah_comparisons FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- S15: is this the newest text of its Edition that passed the import check, or does it have
-- the same words? Asked for one Surah, or with NULL for all of them. The newest is the one
-- that its publisher released last, whenever we got it.
CREATE FUNCTION text_is_latest(p_version UUID, p_surah SMALLINT) RETURNS BOOLEAN LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH newest AS (
        SELECT n.id FROM text_versions v JOIN text_versions n ON n.edition_id = v.edition_id
        WHERE v.id = p_version AND n.passed_at IS NOT NULL AND n.state <> 'refused'
        ORDER BY n.released_at DESC, n.created_at DESC, n.id LIMIT 1
    )
    SELECT EXISTS (SELECT FROM newest WHERE id = p_version) OR EXISTS (SELECT FROM newest) AND NOT EXISTS (
        SELECT FROM (SELECT * FROM segments WHERE text_version_id = p_version AND (p_surah IS NULL OR surah_id = p_surah)) a
        FULL JOIN (SELECT * FROM segments WHERE text_version_id = (SELECT id FROM newest) AND (p_surah IS NULL OR surah_id = p_surah)) b
            USING (surah_id, ayah_from, ayah_to, spoken_sha256, spoken_without_added_sha256)
        WHERE a.text_version_id IS NULL OR b.text_version_id IS NULL
    )
$$;

-- +goose Down
DROP FUNCTION text_is_latest(UUID, SMALLINT);
DROP TABLE surah_comparisons, segments, import_checks, text_versions;
DROP FUNCTION keep_surah_comparison();
DROP FUNCTION keep_import_check();
DROP FUNCTION refuse_later_segment();
DROP FUNCTION keep_segment();
DROP FUNCTION keep_text_version();
DROP FUNCTION is_purged_now(UUID);
DROP FUNCTION runs_text(JSONB);
DROP EXTENSION btree_gist;
