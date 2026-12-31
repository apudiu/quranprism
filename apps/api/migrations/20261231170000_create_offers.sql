-- +goose Up
-- What may be heard, and where (docs/prd/recitation.md, sources.md; contracts 1). **The rule
-- stands here and nowhere else**: offer_of_reciter has what is the same for all Surahs of a
-- voice, offer_of_surah the rest, and offered_recitation puts both together. Everybody who
-- wants to know asks that view, and blocked_in for a country.
--
-- Each point is written as CASE WHEN it is met THEN NULL ELSE its name END, and never the
-- other way round: what is unknown (NULL) is then missing, and never a yes.

-- S15 as before, and a note that differs counts as well (S98): the page shows them, and a
-- publisher may have corrected one for a good reason.
CREATE OR REPLACE FUNCTION text_is_latest(p_version UUID, p_surah SMALLINT) RETURNS BOOLEAN LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH newest AS (
        SELECT n.id FROM text_versions v JOIN text_versions n ON n.edition_id = v.edition_id
        WHERE v.id = p_version AND n.passed_at IS NOT NULL AND n.state <> 'refused'
        ORDER BY n.released_at DESC, n.created_at DESC, n.id LIMIT 1
    )
    SELECT EXISTS (SELECT FROM newest WHERE id = p_version) OR EXISTS (SELECT FROM newest) AND NOT EXISTS (
        SELECT FROM (SELECT * FROM segments WHERE text_version_id = p_version AND (p_surah IS NULL OR surah_id = p_surah)) a
        FULL JOIN (SELECT * FROM segments WHERE text_version_id = (SELECT id FROM newest) AND (p_surah IS NULL OR surah_id = p_surah)) b
            USING (surah_id, ayah_from, ayah_to, spoken_sha256, spoken_without_added_sha256, notes_raw)
        WHERE a.text_version_id IS NULL OR b.text_version_id IS NULL
    )
$$;

-- As before, and a file for a passage that this voice does not read covers nothing: a Surah
-- with one is never whole (S88). No such file is let in either, whoever brings it.
CREATE OR REPLACE FUNCTION surah_files_sha256(p_reciter UUID, p_version UUID, p_surah SMALLINT) RETURNS TEXT LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT CASE WHEN bool_or(p.ayah_from > 0) AND bool_and(p.ayah_from = 0 OR f.id IS NOT NULL) THEN encode(sha256(convert_to(
        string_agg(p.ayah_from || '-' || p.ayah_to || ' ' || p.text_sha256 || ' ' || f.sha256, E'\n' ORDER BY p.ayah_from), 'UTF8')), 'hex') END
    FROM reciter_passages(p_reciter, p_version, p_surah) p
    LEFT JOIN audio_files f ON f.reciter_id = p_reciter AND f.surah_id = p_surah AND f.is_current
        AND (f.ayah_from, f.ayah_to, f.text_sha256) = (p.ayah_from, p.ayah_to, p.text_sha256) AND is_read(p.text_sha256)
$$;
-- +goose StatementBegin
CREATE FUNCTION refuse_file_of_nothing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'this voice does not read %:%-%: only added words stand there', NEW.surah_id, NEW.ayah_from, NEW.ayah_to USING ERRCODE = 'integrity_constraint_violation';
END
$$;
-- +goose StatementEnd
CREATE TRIGGER audio_files_are_of_what_is_read BEFORE INSERT ON audio_files FOR EACH ROW
    WHEN (is_read(NEW.text_sha256) IS NOT TRUE) EXECUTE FUNCTION refuse_file_of_nothing();

-- What a Reciter needs a permission for, and from which Source (contracts 1, point 3). In a
-- demo installation, what is in the state demo itself needs none yet for its text or its
-- sound. `recording` is always needed: nobody records first and asks later (SRC-15).
CREATE FUNCTION uses_to_cover(p_reciter UUID, p_state TEXT) RETURNS TABLE (use TEXT, source_id UUID) LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT u.use, u.source_id
    FROM reciters r
    LEFT JOIN editions e ON e.id = r.edition_id
    LEFT JOIN installation i ON i.mode = 'demo'
    CROSS JOIN LATERAL (VALUES
        ('text_display',    e.source_id, e.id IS NOT NULL AND NOT (i.mode IS NOT NULL AND e.state = 'demo')),
        ('recording',       e.source_id, e.id IS NOT NULL AND r.commissioned),
        ('audio_hosting',   r.source_id, r.kind = 'hosted' AND NOT (i.mode IS NOT NULL AND p_state = 'demo')),
        ('storage',         r.source_id, r.kind = 'hosted' AND NOT (i.mode IS NOT NULL AND p_state = 'demo')),
        ('audio_streaming', r.source_id, r.kind <> 'hosted' AND NOT (i.mode IS NOT NULL AND p_state = 'demo'))
    ) u (use, source_id, is_needed)
    WHERE r.id = p_reciter AND u.is_needed IS NOT FALSE
$$;

-- What a Reciter lacks on a day, whichever Surah it is about; nothing is missing if the list
-- is empty. p_state is the state to ask for: its own, or the one that it is about to get.
CREATE FUNCTION offer_of_reciter(p_reciter UUID, p_state TEXT, p_day DATE)
RETURNS TABLE (missing TEXT[], only_latest BOOLEAN, selectable BOOLEAN, is_demo BOOLEAN) LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT array_remove(ARRAY [
        -- 1. The Reciter is published and not disabled, and so are its Edition and Translator.
        -- In a demo installation, demo counts as published, and in a public one it never does.
        CASE WHEN p_state = 'published' OR (p_state = 'demo' AND i.mode IS NOT NULL) THEN NULL ELSE 'reciter.published' END,
        CASE WHEN r.edition_id IS NULL OR e.state = 'published' OR (e.state = 'demo' AND i.mode IS NOT NULL) THEN NULL ELSE 'edition.published' END,
        CASE WHEN r.edition_id IS NULL OR NOT t.is_disabled THEN NULL ELSE 'translator.enabled' END,
        -- 2. Every Source is approved: that of the voice, and that of the text.
        CASE WHEN s.state = 'approved' THEN NULL ELSE 'source.approval' END,
        CASE WHEN r.edition_id IS NULL OR es.state = 'approved' THEN NULL ELSE 'edition.source' END,
        -- 4. Somebody confirmed that the voice is human.
        CASE WHEN (p_state = 'demo' AND i.mode IS NOT NULL) OR EXISTS (
            SELECT FROM voice_confirmations c WHERE c.reciter_id = r.id AND c.withdrawn_at IS NULL) THEN NULL ELSE 'voice.confirmation' END
    ], NULL)
    -- 3. Each use is covered by a permission in force. Here one counts that holds only for the
    -- newest text, and only_latest says whether it does not go without such a one: then
    -- offer_of_surah asks whether the text is the newest.
    || ARRAY (SELECT 'permission.' || u.use FROM uses_to_cover(p_reciter, p_state) u
        WHERE NOT EXISTS (SELECT FROM permissions_for(u.use, u.source_id, r.edition_id, r.id, p_day, TRUE))),
    EXISTS (SELECT FROM uses_to_cover(p_reciter, p_state) u
        WHERE EXISTS (SELECT FROM permissions_for(u.use, u.source_id, r.edition_id, r.id, p_day, TRUE))
          AND NOT EXISTS (SELECT FROM permissions_for(u.use, u.source_id, r.edition_id, r.id, p_day, FALSE))),
    -- A disabled Language only leaves lists and new choices (ADM-2).
    NOT l.is_disabled,
    p_state = 'demo' OR COALESCE(e.state = 'demo', FALSE)
    FROM reciters r
    JOIN languages l ON l.id = r.language_id
    JOIN sources s ON s.id = r.source_id
    LEFT JOIN editions e ON e.id = r.edition_id
    LEFT JOIN translators t ON t.id = e.translator_id
    LEFT JOIN sources es ON es.id = e.source_id
    LEFT JOIN installation i ON i.mode = 'demo'
    WHERE r.id = p_reciter
$$;

-- The listening checks that hold for exactly these files and this text (SRC-15, S64). That
-- the listener is not the narrator, the table itself keeps.
CREATE FUNCTION listening_checks_of(p_reciter UUID, p_surah SMALLINT, p_version UUID, p_files TEXT) RETURNS SETOF listening_checks LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT k.* FROM listening_checks k
    WHERE k.reciter_id = p_reciter AND k.surah_id = p_surah AND k.text_version_id IS NOT DISTINCT FROM p_version AND k.files_sha256 = p_files
      AND k.ended_at IS NULL AND k.withdrawn_at IS NULL
$$;

-- What one Surah of it lacks, with this text and these files (their common fingerprint).
CREATE FUNCTION offer_of_surah(p_reciter UUID, p_surah SMALLINT, p_version UUID, p_files TEXT, p_only_latest BOOLEAN)
RETURNS TABLE (missing TEXT[]) LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT array_remove(ARRAY [
        -- 1. A translation has a published text, and it is one of this Edition. Arabic has none to name.
        CASE WHEN (r.edition_id IS NULL AND p_version IS NULL) OR v.state = 'published' THEN NULL ELSE 'text.published' END,
        -- 3. Where a permission holds only for the newest text, it is that, or has the same
        -- words in this Surah (S15). There is one Arabic text, so it is always the newest.
        CASE WHEN NOT p_only_latest OR r.edition_id IS NULL OR text_is_latest(p_version, p_surah) THEN NULL ELSE 'text.latest' END,
        -- 4. What was recorded for us was heard by somebody who is not the narrator. In a demo, too.
        CASE WHEN NOT r.commissioned
            OR EXISTS (SELECT FROM listening_checks_of(r.id, p_surah, p_version, p_files)) THEN NULL ELSE 'audio.listening' END
    ], NULL)
    FROM reciters r
    LEFT JOIN text_versions v ON v.id = p_version AND v.edition_id = r.edition_id
    WHERE r.id = p_reciter
$$;

-- That somebody has looked into what a machine found about one file, and why it may stay
-- (ADM-20). It is about the file, so another file has to be looked at anew, and only that.
CREATE TABLE audio_clearings (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_id    UUID NOT NULL REFERENCES audio_files (id) ON DELETE RESTRICT,
    finding    TEXT NOT NULL,
    about      TEXT[] NOT NULL, -- for the same bytes elsewhere: where. A place more is a new finding
    reason     TEXT NOT NULL CONSTRAINT audio_clearings_reason CHECK (is_visible(reason)),
    created_by UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audio_clearings_file_id ON audio_clearings (file_id);

-- Who of staff has opened which file. Nobody clears what they have not opened. Kept for 30 days.
CREATE TABLE audio_openings (
    file_id   UUID NOT NULL REFERENCES audio_files (id) ON DELETE RESTRICT,
    user_id   UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    what      TEXT NOT NULL CHECK (what IN ('sound', 'cover')),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (file_id, user_id, what)
);
CREATE INDEX idx_audio_openings_user_id ON audio_openings (user_id);

-- The audio check of a Surah (ADM-20, S64): over exactly the files that were there, all
-- findings cleared, and somebody listened to all of it and says where the Bismillah is.
CREATE TABLE audio_checks (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reciter_id         UUID NOT NULL REFERENCES reciters (id) ON DELETE RESTRICT,
    surah_id           SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    text_version_id    UUID REFERENCES text_versions (id) ON DELETE RESTRICT, -- none for Arabic
    files_sha256       TEXT NOT NULL,
    listening_check_id UUID NOT NULL REFERENCES listening_checks (id) ON DELETE RESTRICT,
    bismillah          TEXT CONSTRAINT audio_checks_bismillah_is CHECK (bismillah IN ('separate', 'inside_first_ayah')), -- REC-18
    created_by         UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Surah 1 has it as its Ayah 1, and Surah 9 has none.
    CONSTRAINT audio_checks_bismillah CHECK ((bismillah IS NULL) = (surah_id IN (1, 9)))
);
CREATE INDEX idx_audio_checks_place ON audio_checks (reciter_id, surah_id);
CREATE INDEX idx_audio_checks_text ON audio_checks (text_version_id);
CREATE INDEX idx_audio_checks_listening ON audio_checks (listening_check_id);

-- Those that hold for exactly these files and this text.
CREATE FUNCTION audio_checks_of(p_reciter UUID, p_surah SMALLINT, p_version UUID, p_files TEXT) RETURNS SETOF audio_checks LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT c.* FROM audio_checks c JOIN listening_checks_of(p_reciter, p_surah, p_version, p_files) k ON k.id = c.listening_check_id
    WHERE c.reciter_id = p_reciter AND c.surah_id = p_surah AND c.text_version_id IS NOT DISTINCT FROM p_version AND c.files_sha256 = p_files
$$;

-- One Surah of one voice: whether it is published, with which text and which files. No row is
-- the same as a draft.
CREATE TABLE reciter_surahs (
    reciter_id      UUID NOT NULL REFERENCES reciters (id) ON DELETE RESTRICT,
    surah_id        SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    state           TEXT NOT NULL CHECK (state IN ('draft', 'published', 'withdrawn')),
    text_version_id UUID REFERENCES text_versions (id) ON DELETE RESTRICT, -- what is served; none for Arabic
    -- What it rests on. The triggers below keep these files those that are there.
    files_sha256    TEXT,
    audio_check_id  UUID REFERENCES audio_checks (id) ON DELETE RESTRICT,
    bismillah       TEXT CHECK (bismillah IN ('separate', 'inside_first_ayah')), -- as the audio check says
    reason          TEXT NOT NULL DEFAULT '', -- why it was withdrawn
    decided_by      UUID REFERENCES users (id) ON DELETE SET NULL, -- nobody: the program itself
    decided_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (reciter_id, surah_id),
    CONSTRAINT reciter_surahs_reason CHECK ((state = 'withdrawn') = is_visible(reason))
);
CREATE INDEX idx_reciter_surahs_text ON reciter_surahs (text_version_id);
CREATE INDEX idx_reciter_surahs_check ON reciter_surahs (audio_check_id);

-- Contracts 1: what may be heard at this moment. Where, blocked_in says.
CREATE VIEW offered_recitation AS
SELECT rs.reciter_id, rs.surah_id, rs.text_version_id, a.selectable, a.is_demo
FROM reciters r
-- 1 to 4, for all of its Surahs. OFFSET 0 changes no row: without it PostgreSQL would take
-- the function apart and look for the permissions again for every single Surah.
CROSS JOIN LATERAL (SELECT * FROM offer_of_reciter(r.id, r.state, catalog_today()) x (missing, only_latest, selectable, is_demo) OFFSET 0) a
JOIN reciter_surahs rs ON rs.reciter_id = r.id
CROSS JOIN LATERAL offer_of_surah(r.id, rs.surah_id, rs.text_version_id, rs.files_sha256, a.only_latest) b (missing) -- and for this one
WHERE a.missing = '{}' AND b.missing = '{}'
  AND rs.state = 'published'; -- 5, which surah_stands looks after

-- Whether a Reciter is blocked in a country (SRC-8): by a block on it, its Edition or one of
-- their Sources, or because a use that it needs is allowed by no record there. A country that
-- is unknown (NULL, or none of ISO) counts as blocked as soon as there is any block or any
-- limit to countries (S36, S69), and so does a Reciter that there is not.
--
-- A permission may hold only for the newest text. If it is that one which allows this
-- country, and another one which allows the Surahs with an older text elsewhere, then all of
-- the Reciter is blocked here: better too little than a Surah that nobody allowed.
CREATE FUNCTION blocked_in_on(p_reciter UUID, p_country TEXT, p_day DATE) RETURNS BOOLEAN LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT COALESCE((
        SELECT EXISTS (
            SELECT FROM country_blocks b
            WHERE (b.reciter_id = r.id OR b.edition_id = r.edition_id OR b.source_id = r.source_id OR b.source_id = e.source_id)
              AND (b.country = p_country OR (p_country = ANY (country_codes())) IS NOT TRUE)
        ) OR EXISTS (
            SELECT FROM uses_to_cover(r.id, r.state) u
            WHERE NOT EXISTS (SELECT FROM permissions_in(u.use, u.source_id, r.edition_id, r.id, p_day, p_country, FALSE))
              AND NOT (EXISTS (SELECT FROM permissions_in(u.use, u.source_id, r.edition_id, r.id, p_day, p_country, TRUE))
                  -- Without such a record nothing older is offered at all, or nothing older is there.
                  AND (a.only_latest OR NOT EXISTS (SELECT FROM offered_recitation o WHERE o.reciter_id = r.id
                      AND o.text_version_id IS NOT NULL AND NOT text_is_latest(o.text_version_id, o.surah_id))))
        )
        FROM reciters r
        LEFT JOIN editions e ON e.id = r.edition_id
        CROSS JOIN LATERAL offer_of_reciter(r.id, r.state, p_day) a
        WHERE r.id = p_reciter
    ), TRUE)
$$;

CREATE FUNCTION blocked_in(p_reciter UUID, p_country TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT blocked_in_on(p_reciter, p_country, catalog_today())
$$;

-- All countries in which it is blocked. Those that the same blocks and the same records name
-- have the same answer, so one of them speaks for all.
CREATE FUNCTION blocked_countries(p_reciter UUID, p_day DATE) RETURNS TEXT[] LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH named AS (
        SELECT x.country, x.id
        FROM reciters r
        LEFT JOIN editions e ON e.id = r.edition_id
        CROSS JOIN LATERAL (
            SELECT b.country, b.id FROM country_blocks b WHERE b.reciter_id = r.id OR b.edition_id = r.edition_id OR b.source_id IN (r.source_id, e.source_id)
            UNION ALL SELECT unnest(p.countries), p.id FROM permission_records p WHERE p.source_id IN (r.source_id, e.source_id)
        ) x
        WHERE r.id = p_reciter
    ), alike AS MATERIALIZED (
        SELECT array_agg(n.country) AS countries, MIN(n.country) AS one
        FROM (
            SELECT c.country, array_agg(m.id ORDER BY m.id) AS named_by
            FROM unnest(country_codes()) c (country) LEFT JOIN named m ON m.country = c.country GROUP BY c.country
        ) n
        GROUP BY n.named_by
    )
    SELECT ARRAY (
        SELECT c FROM (SELECT countries FROM alike WHERE blocked_in_on(p_reciter, one, p_day)) b CROSS JOIN unnest(b.countries) c ORDER BY 1
    )
$$;

-- Another file with the same bytes, wherever it is.
CREATE INDEX idx_audio_files_bytes ON audio_files (sha256) WHERE is_current;

-- The verses of disjoint letters alone, and passages of nothing else: 2:1, 3:1, 7:1, 19:1, 20:1,
-- 26:1, 28:1, 29:1, 30:1, 31:1, 32:1, 36:1, 40:1, 41:1, 42:1, 42:2, 43:1, 44:1, 45:1 and 46:1.
-- In the pinned text they are those without any vowel sign, and a test compares the two. Each
-- letter is read by its name, and long: how much is written says nothing about their length.
CREATE FUNCTION is_disjoint_letters(p_surah SMALLINT, p_from SMALLINT, p_to SMALLINT) RETURNS BOOLEAN LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT p_from BETWEEN 1 AND p_to AND p_to <= CASE WHEN p_surah = 42 THEN 2
        WHEN p_surah IN (2, 3, 7, 19, 20, 26, 28, 29, 30, 31, 32, 36, 40, 41, 43, 44, 45, 46) THEN 1 ELSE 0 END
$$;

-- What a machine finds about the files of a Reciter for a text, in one Surah or with NULL in
-- all (ADM-20): nothing that is certainly wrong, but each has to be opened and cleared by a
-- person. Nothing is a finding because a voice is slow: a length is compared with the pace
-- that this Reciter has in all files. The limits are ours, for recitations and readings alike.
CREATE FUNCTION audio_findings(p_reciter UUID, p_version UUID, p_surah SMALLINT)
RETURNS TABLE (surah_id SMALLINT, ayah_from SMALLINT, ayah_to SMALLINT, file_id UUID, finding TEXT, about TEXT[], expected_ms INTEGER, is_cleared BOOLEAN) LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH read AS MATERIALIZED ( -- how much sound there is for how many letters. The 5 are for the breath at both ends
        SELECT f.id, GREATEST(f.duration_ms - f.silence_start_ms - f.silence_end_ms, 1)::DOUBLE PRECISION AS sound_ms, 5 + CASE
            WHEN r.edition_id IS NULL AND f.ayah_from = 0 THEN (SELECT length(s.bismillah) FROM surahs s WHERE s.id = f.surah_id)
            WHEN r.edition_id IS NULL THEN (SELECT length(a.text) FROM ayahs a WHERE a.surah_id = f.surah_id AND a.number = f.ayah_from)
            ELSE (SELECT CASE WHEN r.reads_added THEN length(g.spoken)
                        ELSE (SELECT SUM(length(x ->> 's'))::INTEGER FROM jsonb_array_elements(g.runs) x WHERE x ->> 'k' = 'text') END
                    + CASE WHEN r.reads_notes THEN length(g.notes_raw) ELSE 0 END
                FROM segments g WHERE g.text_version_id = f.text_version_id AND g.ayah_from = GREATEST(f.ayah_from, 1)
                    AND g.surah_id = CASE WHEN f.ayah_from = 0 THEN 1 ELSE f.surah_id END)
        END AS letters, is_disjoint_letters(f.surah_id, f.ayah_from, f.ayah_to) AS is_spelled
        FROM audio_files f JOIN reciters r ON r.id = f.reciter_id
        WHERE f.reciter_id = p_reciter AND f.is_current
    ), pace AS MATERIALIZED (
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY sound_ms / letters) AS usual, COUNT(*) AS files FROM read WHERE NOT is_spelled
    ), found AS (
        SELECT f.surah_id, f.ayah_from, f.ayah_to, f.id AS file_id, x.finding, x.about, x.expected_ms
        FROM surahs s
        CROSS JOIN LATERAL reciter_passages(p_reciter, p_version, s.id) p
        JOIN audio_files f ON f.reciter_id = p_reciter AND f.surah_id = s.id AND f.is_current
            AND (f.ayah_from, f.ayah_to, f.text_sha256) = (p.ayah_from, p.ayah_to, p.text_sha256)
        JOIN read d ON d.id = f.id
        CROSS JOIN pace
        CROSS JOIN LATERAL (
            SELECT m AS finding, '{}'::TEXT[] AS about, NULL::INTEGER AS expected_ms FROM unnest(f.findings) m -- cover, tags, trailing_bytes, silence_unclear
            UNION ALL SELECT 'silence', '{}', NULL WHERE GREATEST(f.silence_start_ms, f.silence_end_ms) > 3000 OR f.silence_inside_ms > 5000
            -- A clean file near full scale has up to 50 such samples a second, cut tops give thousands.
            UNION ALL SELECT 'clipping', '{}', NULL WHERE f.full_scale_samples > 0.1 * f.duration_ms
            UNION ALL SELECT 'cut_off', '{}', NULL WHERE f.abrupt_end
            -- Voices are only turned down to -20 LUFS and never up (PB-28).
            UNION ALL SELECT 'quiet', '{}', NULL WHERE f.loudness_lufs < -20
            -- With a few files nobody knows the pace yet. Then only what no human reads is found.
            UNION ALL SELECT 'length', '{}', CASE WHEN files >= 5 THEN round(usual * d.letters)::INTEGER END
                WHERE NOT d.is_spelled AND (d.letters IS NULL OR d.sound_ms / d.letters NOT BETWEEN 20 AND 1500
                    OR (files >= 5 AND d.sound_ms / d.letters NOT BETWEEN usual / 1.8 AND usual * 1.8))
            UNION ALL SELECT 'same_bytes', array_agg(o.reciter_id || ' ' || o.surah_id || ' ' || o.ayah_from || ' ' || o.ayah_to ORDER BY o.reciter_id, o.surah_id, o.ayah_from), NULL
                FROM audio_files o WHERE o.sha256 = f.sha256 AND o.is_current AND o.id <> f.id
                    -- The Bismillah of one voice may well be one file for many Surahs, and that of its
                    -- 1:1. The same one of two voices is a mistake, like any other file.
                    -- Its text is written in two ways (95 and 97), and read in one.
                    AND NOT (o.reciter_id = f.reciter_id AND (o.ayah_from = 0 OR (o.surah_id, o.ayah_from, o.ayah_to) = (1, 1, 1))
                        AND (f.ayah_from = 0 OR (f.surah_id, f.ayah_from, f.ayah_to) = (1, 1, 1)))
                HAVING COUNT(*) > 0
        ) x
        WHERE p_surah IS NULL OR s.id = p_surah
    )
    SELECT n.surah_id, n.ayah_from, n.ayah_to, n.file_id, n.finding, n.about, n.expected_ms,
        EXISTS (SELECT FROM audio_clearings c WHERE c.file_id = n.file_id AND c.finding = n.finding AND n.about <@ c.about)
    FROM found n
$$;

-- Whether what a published Surah rests on is still so: it has all its files (REC-6), they are
-- those of its audio check, and that still holds.
CREATE FUNCTION surah_stands(p reciter_surahs) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT COALESCE(p.files_sha256 = surah_files_sha256(p.reciter_id, p.text_version_id, p.surah_id)
        AND EXISTS (SELECT FROM audio_checks_of(p.reciter_id, p.surah_id, p.text_version_id, p.files_sha256) c
            WHERE c.id = p.audio_check_id AND c.bismillah IS NOT DISTINCT FROM p.bismillah), FALSE)
$$;

-- How far each Surah of a Reciter is on its way to the listeners, or with p_surah one: for
-- this text, or with NULL for what is served, else for the newest text that passed its check.
-- missing asks as if the Surah and its Reciter were published, or in a demo the Reciter shown there.
CREATE FUNCTION surah_standings(p_reciter UUID, p_version UUID, p_surah SMALLINT)
RETURNS TABLE (surah_id SMALLINT, state TEXT, text_version_id UUID, files_sha256 TEXT, audio_check_id UUID, bismillah TEXT, open_findings INTEGER, missing TEXT[]) LANGUAGE sql STABLE PARALLEL SAFE AS $$
    WITH at AS MATERIALIZED (
        SELECT s.id AS surah_id, COALESCE(rs.state, 'draft') AS state, x.version, surah_files_sha256(p_reciter, x.version, s.id) AS files
        FROM surahs s
        LEFT JOIN reciter_surahs rs ON rs.reciter_id = p_reciter AND rs.surah_id = s.id
        CROSS JOIN LATERAL (SELECT COALESCE(p_version, CASE WHEN rs.state = 'published' THEN rs.text_version_id END,
            (SELECT v.id FROM text_versions v JOIN reciters r ON r.edition_id = v.edition_id
                WHERE r.id = p_reciter AND v.passed_at IS NOT NULL AND v.state <> 'refused'
                ORDER BY v.released_at DESC, v.created_at DESC, v.id LIMIT 1)) AS version) x
        WHERE p_surah IS NULL OR s.id = p_surah
    ), findings AS MATERIALIZED (
        SELECT t.version, f.surah_id, COUNT(*)::INTEGER AS open
        FROM (SELECT DISTINCT version FROM at) t CROSS JOIN LATERAL audio_findings(p_reciter, t.version, p_surah) f
        WHERE NOT f.is_cleared GROUP BY t.version, f.surah_id
    )
    SELECT t.surah_id, t.state, t.version, t.files, c.id, c.bismillah, COALESCE(f.open, 0),
        a.missing || b.missing || array_remove(ARRAY [
            CASE WHEN t.files IS NOT NULL THEN NULL ELSE 'audio.coverage' END,
            CASE WHEN f.open IS NULL THEN NULL ELSE 'audio.findings' END,
            CASE WHEN 'audio.listening' = ANY (b.missing) OR EXISTS (SELECT FROM listening_checks_of(p_reciter, t.surah_id, t.version, t.files)) THEN NULL ELSE 'audio.listening' END,
            CASE WHEN c.id IS NOT NULL THEN NULL ELSE 'audio.check' END
        ], NULL)
    FROM at t
    JOIN reciters r ON r.id = p_reciter
    CROSS JOIN LATERAL offer_of_reciter(r.id, CASE r.state WHEN 'demo' THEN 'demo' ELSE 'published' END, catalog_today()) a
    CROSS JOIN LATERAL offer_of_surah(r.id, t.surah_id, t.version, t.files, a.only_latest) b
    LEFT JOIN findings f ON f.surah_id = t.surah_id AND f.version IS NOT DISTINCT FROM t.version
    LEFT JOIN LATERAL (SELECT k.id, k.bismillah FROM audio_checks_of(p_reciter, t.surah_id, t.version, t.files) k ORDER BY k.created_at DESC, k.id LIMIT 1) c ON TRUE
$$;

-- +goose StatementBegin
CREATE FUNCTION keep_reciter_surah() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF is_reciter_purged_now(OLD.reciter_id) THEN
            RETURN OLD;
        END IF;
        RAISE EXCEPTION 'what was published is withdrawn and not deleted' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF TG_OP = 'INSERT' AND NEW.state = 'withdrawn' OR TG_OP = 'UPDATE' AND ((OLD.reciter_id, OLD.surah_id) <> (NEW.reciter_id, NEW.surah_id)
            OR (OLD.state, NEW.state) IN (('draft', 'withdrawn'), ('published', 'draft'), ('withdrawn', 'draft'))) THEN
        RAISE EXCEPTION 'a Surah of a Reciter does not become % like this', NEW.state USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.decided_by IS NULL THEN -- the person was deleted
        OLD.decided_by := NULL;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    END IF;
    -- Publishing, and taking away what it rests on, wait for each other here and below: each
    -- would see the other as not yet done, and both would go through. The program locks the
    -- Reciter as well, after its Source.
    PERFORM FROM reciters WHERE id = NEW.reciter_id FOR NO KEY UPDATE;
    IF NEW.state = 'published' AND NOT (surah_stands(NEW)
            AND EXISTS (SELECT FROM reciters r WHERE r.id = NEW.reciter_id AND r.reading_fixed_at IS NOT NULL AND (r.edition_id IS NULL) = (NEW.text_version_id IS NULL))
            AND (NEW.text_version_id IS NULL OR EXISTS (SELECT FROM text_versions v WHERE v.id = NEW.text_version_id AND v.state = 'published'))) THEN
        RAISE EXCEPTION 'Surah % is not whole, not checked, or has no published text', NEW.surah_id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;

-- At the end of each transaction that changed a file or a listening check: nothing stays
-- published that does not rest on it any more. The program withdraws it before; whoever
-- forgets that, or writes past the program, is stopped here.
CREATE FUNCTION let_nothing_stand_that_fell() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    at RECORD := COALESCE(NEW, OLD);
BEGIN
    PERFORM FROM reciters WHERE id = at.reciter_id FOR NO KEY UPDATE;
    IF EXISTS (SELECT FROM reciter_surahs rs WHERE rs.reciter_id = at.reciter_id AND rs.surah_id = at.surah_id AND rs.state = 'published' AND NOT surah_stands(rs)) THEN
        RAISE EXCEPTION 'Surah % is published with files or a check that are gone', at.surah_id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NULL;
END
$$;

CREATE FUNCTION keep_audio_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF COALESCE(NEW.files_sha256 = surah_files_sha256(NEW.reciter_id, NEW.text_version_id, NEW.surah_id), FALSE)
            AND EXISTS (SELECT FROM listening_checks_of(NEW.reciter_id, NEW.surah_id, NEW.text_version_id, NEW.files_sha256) WHERE id = NEW.listening_check_id)
            AND NOT EXISTS (SELECT FROM audio_findings(NEW.reciter_id, NEW.text_version_id, NEW.surah_id) WHERE NOT is_cleared) THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Surah % has findings that nobody cleared, or nobody listened to these files', NEW.surah_id USING ERRCODE = 'integrity_constraint_violation';
    ELSIF TG_OP = 'DELETE' THEN
        IF is_reciter_purged_now(OLD.reciter_id) THEN
            RETURN OLD;
        END IF;
    ELSE
        IF NEW.created_by IS NULL THEN OLD.created_by := NULL; END IF;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION '% of an audio check is refused: it says what somebody heard', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END
$$;

CREATE FUNCTION keep_audio_clearing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF EXISTS (SELECT FROM audio_files f WHERE f.id = OLD.file_id AND is_reciter_purged_now(f.reciter_id)) THEN
            RETURN OLD;
        END IF;
    ELSE
        IF NEW.created_by IS NULL THEN OLD.created_by := NULL; END IF;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION '% of what somebody cleared is refused', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END
$$;
-- +goose StatementEnd

CREATE TRIGGER reciter_surahs_keep_the_rule BEFORE INSERT OR UPDATE OR DELETE ON reciter_surahs FOR EACH ROW EXECUTE FUNCTION keep_reciter_surah();
CREATE TRIGGER reciter_surahs_are_not_emptied BEFORE TRUNCATE ON reciter_surahs FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE CONSTRAINT TRIGGER audio_files_carry_what_is_published AFTER INSERT OR UPDATE OR DELETE ON audio_files DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION let_nothing_stand_that_fell();
CREATE CONSTRAINT TRIGGER listening_checks_carry_what_is_published AFTER DELETE ON listening_checks DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION let_nothing_stand_that_fell();
-- Only when it ends: erasing a member of staff changes many of them, and locks no Reciter for it.
CREATE CONSTRAINT TRIGGER listening_checks_end_what_is_published AFTER UPDATE ON listening_checks DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW WHEN ((OLD.reciter_id, OLD.surah_id, OLD.text_version_id, OLD.files_sha256, OLD.ended_at, OLD.withdrawn_at)
        IS DISTINCT FROM (NEW.reciter_id, NEW.surah_id, NEW.text_version_id, NEW.files_sha256, NEW.ended_at, NEW.withdrawn_at))
    EXECUTE FUNCTION let_nothing_stand_that_fell();
CREATE TRIGGER audio_checks_are_only_added BEFORE INSERT OR UPDATE OR DELETE ON audio_checks FOR EACH ROW EXECUTE FUNCTION keep_audio_check();
CREATE TRIGGER audio_checks_are_not_emptied BEFORE TRUNCATE ON audio_checks FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER audio_clearings_are_only_added BEFORE UPDATE OR DELETE ON audio_clearings FOR EACH ROW EXECUTE FUNCTION keep_audio_clearing();
CREATE TRIGGER audio_clearings_are_not_emptied BEFORE TRUNCATE ON audio_clearings FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- What was offered when somebody looked last. A job compares it with what is offered now, so
-- that an end is noticed also when nobody did anything, as when a permission runs out.
CREATE TABLE offers_seen (
    reciter_id UUID NOT NULL REFERENCES reciters (id) ON DELETE RESTRICT,
    surah_id   SMALLINT NOT NULL REFERENCES surahs (id) ON DELETE RESTRICT,
    PRIMARY KEY (reciter_id, surah_id)
);
CREATE TABLE blocks_seen (
    reciter_id UUID PRIMARY KEY REFERENCES reciters (id) ON DELETE RESTRICT,
    countries  TEXT[] NOT NULL
);

-- What stopped being offered, in the order in which it was noticed. Written by that job alone.
CREATE TABLE offer_endings (
    id         BIGINT PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    reciter_id UUID NOT NULL REFERENCES reciters (id) ON DELETE RESTRICT,
    surah_id   SMALLINT REFERENCES surahs (id) ON DELETE RESTRICT, -- none: all that this Reciter still has
    countries  TEXT[] NOT NULL DEFAULT '{}', -- only there. Empty: everywhere
    reasons    TEXT[] NOT NULL CHECK (cardinality(reasons) > 0),
    noticed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT offer_endings_where CHECK ((surah_id IS NULL) = (cardinality(countries) > 0))
);
CREATE INDEX idx_offer_endings_reciter_id ON offer_endings (reciter_id);
-- How far each of those who want to know has got.
CREATE TABLE offer_listeners (
    name    TEXT PRIMARY KEY,
    told_to BIGINT NOT NULL DEFAULT 0
);

-- +goose Down
DROP TABLE offer_listeners, offer_endings, blocks_seen, offers_seen;
DROP TRIGGER audio_files_carry_what_is_published ON audio_files;
DROP TRIGGER listening_checks_carry_what_is_published ON listening_checks;
DROP TRIGGER listening_checks_end_what_is_published ON listening_checks;
DROP FUNCTION let_nothing_stand_that_fell();
DROP FUNCTION surah_stands(reciter_surahs);
DROP FUNCTION surah_standings(UUID, UUID, SMALLINT);
DROP FUNCTION audio_findings(UUID, UUID, SMALLINT);
DROP FUNCTION is_disjoint_letters(SMALLINT, SMALLINT, SMALLINT);
DROP INDEX idx_audio_files_bytes;
DROP FUNCTION blocked_countries(UUID, DATE);
DROP FUNCTION blocked_in(UUID, TEXT);
DROP FUNCTION blocked_in_on(UUID, TEXT, DATE);
DROP VIEW offered_recitation;
DROP TABLE reciter_surahs;
DROP FUNCTION keep_reciter_surah();
DROP FUNCTION audio_checks_of(UUID, SMALLINT, UUID, TEXT);
DROP TABLE audio_checks;
DROP FUNCTION keep_audio_check();
DROP TABLE audio_openings, audio_clearings;
DROP FUNCTION keep_audio_clearing();
DROP FUNCTION offer_of_surah(UUID, SMALLINT, UUID, TEXT, BOOLEAN);
DROP FUNCTION listening_checks_of(UUID, SMALLINT, UUID, TEXT);
DROP FUNCTION offer_of_reciter(UUID, TEXT, DATE);
DROP FUNCTION uses_to_cover(UUID, TEXT);
DROP TRIGGER audio_files_are_of_what_is_read ON audio_files;
DROP FUNCTION refuse_file_of_nothing();
CREATE OR REPLACE FUNCTION surah_files_sha256(p_reciter UUID, p_version UUID, p_surah SMALLINT) RETURNS TEXT LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT CASE WHEN bool_or(p.ayah_from > 0) AND bool_and(p.ayah_from = 0 OR f.id IS NOT NULL) THEN encode(sha256(convert_to(
        string_agg(p.ayah_from || '-' || p.ayah_to || ' ' || p.text_sha256 || ' ' || f.sha256, E'\n' ORDER BY p.ayah_from), 'UTF8')), 'hex') END
    FROM reciter_passages(p_reciter, p_version, p_surah) p
    LEFT JOIN audio_files f ON f.reciter_id = p_reciter AND f.surah_id = p_surah AND f.is_current
        AND (f.ayah_from, f.ayah_to, f.text_sha256) = (p.ayah_from, p.ayah_to, p.text_sha256)
$$;
CREATE OR REPLACE FUNCTION text_is_latest(p_version UUID, p_surah SMALLINT) RETURNS BOOLEAN LANGUAGE sql STABLE PARALLEL SAFE AS $$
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
