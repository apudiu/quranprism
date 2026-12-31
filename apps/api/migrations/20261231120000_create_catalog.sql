-- +goose Up
-- Who we take translations and recordings from, what they allow us, and what there is in
-- which language (docs/prd/sources.md, translation.md). The rules about what may be shown
-- stand here where they can, so that no program gets around them.

-- The countries of ISO 3166-1, and XK, which everybody uses for Kosovo. UK is none of them:
-- a block on it would hold nobody back, because the proxy says GB.
CREATE FUNCTION country_codes() RETURNS TEXT[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT '{
        AD, AE, AF, AG, AI, AL, AM, AO, AQ, AR, AS, AT, AU, AW, AX, AZ, BA, BB, BD, BE, BF,
        BG, BH, BI, BJ, BL, BM, BN, BO, BQ, BR, BS, BT, BV, BW, BY, BZ, CA, CC, CD, CF, CG,
        CH, CI, CK, CL, CM, CN, CO, CR, CU, CV, CW, CX, CY, CZ, DE, DJ, DK, DM, DO, DZ, EC,
        EE, EG, EH, ER, ES, ET, FI, FJ, FK, FM, FO, FR, GA, GB, GD, GE, GF, GG, GH, GI, GL,
        GM, GN, GP, GQ, GR, GS, GT, GU, GW, GY, HK, HM, HN, HR, HT, HU, ID, IE, IL, IM, IN,
        IO, IQ, IR, IS, IT, JE, JM, JO, JP, KE, KG, KH, KI, KM, KN, KP, KR, KW, KY, KZ, LA,
        LB, LC, LI, LK, LR, LS, LT, LU, LV, LY, MA, MC, MD, ME, MF, MG, MH, MK, ML, MM, MN,
        MO, MP, MQ, MR, MS, MT, MU, MV, MW, MX, MY, MZ, NA, NC, NE, NF, NG, NI, NL, NO, NP,
        NR, NU, NZ, OM, PA, PE, PF, PG, PH, PK, PL, PM, PN, PR, PS, PT, PW, PY, QA, RE, RO,
        RS, RU, RW, SA, SB, SC, SD, SE, SG, SH, SI, SJ, SK, SL, SM, SN, SO, SR, SS, ST, SV,
        SX, SY, SZ, TC, TD, TF, TG, TH, TJ, TK, TL, TM, TN, TO, TR, TT, TV, TW, TZ, UA, UG,
        UM, US, UY, UZ, VA, VC, VE, VG, VI, VN, VU, WF, WS, XK, YE, YT, ZA, ZM, ZW
    }'::TEXT[]
$$;

-- A date of a permission is a whole day in UTC, whatever the database or a program is set to.
CREATE FUNCTION catalog_today() RETURNS DATE LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT (NOW() AT TIME ZONE 'UTC')::DATE
$$;

-- Whether somebody who reads a text sees anything. Blanks, control characters, marks of
-- direction and letters without a shape are nothing, or an approval could have a reason that
-- nobody can read.
CREATE FUNCTION is_visible(p_text TEXT) RETURNS BOOLEAN LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT p_text ~ ('[^\s\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F'
        || '\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB'
        || '\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]')
$$;

-- +goose StatementBegin
CREATE FUNCTION refuse_new_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'what a row of % is and is called in addresses never changes', TG_TABLE_NAME
        USING ERRCODE = 'integrity_constraint_violation';
END
$$;
-- +goose StatementEnd

-- Which catalog this database is for (SRC-16). `qp migrate:up` writes it once, from
-- CATALOG_MODE, and a program with another setting does not start.
CREATE TABLE installation (
    one_row    BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (one_row),
    mode       TEXT NOT NULL CHECK (mode IN ('public', 'demo')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TRIGGER installation_is_written_once BEFORE UPDATE OR DELETE ON installation
    FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER installation_is_not_emptied BEFORE TRUNCATE ON installation
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

CREATE TABLE languages (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    -- BCP 47 (TRA-1). That the parts are registered ones, the program checks. Every kind of
    -- "ar" beside "ar" itself would be a way to a translator of the Arabic (TRA-2).
    tag          TEXT NOT NULL CONSTRAINT languages_tag_unique UNIQUE
        CONSTRAINT languages_tag CHECK (tag ~ '^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$' AND tag !~ '^(ar-|ara|arb|und|mul|mis|zxx)'),
    name_native  TEXT NOT NULL CONSTRAINT languages_name_native CHECK (is_visible(name_native)),
    name_english TEXT NOT NULL CONSTRAINT languages_name_english CHECK (is_visible(name_english)),
    direction    TEXT NOT NULL CHECK (direction IN ('ltr', 'rtl')),
    is_disabled  BOOLEAN NOT NULL DEFAULT FALSE, -- out of lists and new choices; playlists go on (ADM-2)
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT arabic_is_fixed CHECK (tag <> 'ar' OR (direction = 'rtl' AND NOT is_disabled))
);
CREATE TRIGGER languages_keep_their_tag BEFORE UPDATE ON languages
    FOR EACH ROW WHEN (OLD.id <> NEW.id OR OLD.tag <> NEW.tag) EXECUTE FUNCTION refuse_new_identity();

INSERT INTO languages (tag, name_native, name_english, direction) VALUES
    ('ar', 'العربية', 'Arabic', 'rtl'),
    ('en', 'English', 'English', 'ltr'),
    ('fr', 'Français', 'French', 'ltr'),
    ('zh-Hans', '简体中文', 'Chinese (Simplified)', 'ltr'),
    ('fa', 'فارسی', 'Persian', 'rtl'),
    ('bn', 'বাংলা', 'Bengali', 'ltr');

-- A publisher or rights holder (SRC-1).
CREATE TABLE sources (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug        TEXT NOT NULL CONSTRAINT sources_slug_unique UNIQUE
        CONSTRAINT sources_slug CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name        TEXT NOT NULL CONSTRAINT sources_name CHECK (is_visible(name)),
    kind        TEXT NOT NULL CHECK (kind IN ('institution', 'publisher', 'university_press')),
    -- Listeners get this as a link.
    url         TEXT NOT NULL CONSTRAINT sources_url CHECK (url ~ '^https?://[^[:space:]]+$'),
    description TEXT NOT NULL DEFAULT '', -- the publisher's own words about its approach (SRC-5)
    state       TEXT NOT NULL DEFAULT 'proposed' CHECK (state IN ('proposed', 'approved', 'refused', 'withdrawn')),
    -- What SRC-2 and SRC-3 ask, as far as the answer was yes at the last approval.
    criteria    TEXT[] NOT NULL DEFAULT '{}',
    reason      TEXT NOT NULL DEFAULT '', -- of the last decision; the earlier ones are in the audit log
    decided_by  UUID REFERENCES users (id) ON DELETE SET NULL,
    decided_at  TIMESTAMPTZ,
    -- A purge has two moments (SRC-19): from the first on nothing can be added any more, and
    -- only from the second on all files are gone.
    purge_asked_at TIMESTAMPTZ,
    purged_at      TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT sources_decision_has_a_reason CHECK (state = 'proposed' OR (is_visible(reason) AND decided_at IS NOT NULL)),
    CONSTRAINT sources_approval_meets_the_criteria CHECK (state <> 'approved' OR (is_visible(description) AND criteria @>
        '{recognised_publisher, named_translator, identifiable_edition, traceable_origin, no_copy}'::TEXT[])),
    -- There is no way back. The same publisher begins anew, as another Source.
    CONSTRAINT sources_purge_is_final CHECK (purge_asked_at IS NULL OR state IN ('refused', 'withdrawn')),
    CONSTRAINT sources_purge_was_asked_for CHECK (purged_at IS NULL OR purge_asked_at IS NOT NULL)
);
CREATE TRIGGER sources_keep_their_slug BEFORE UPDATE ON sources
    FOR EACH ROW WHEN (OLD.id <> NEW.id OR OLD.slug <> NEW.slug OR
        (OLD.purge_asked_at IS NOT NULL AND NEW.purge_asked_at IS DISTINCT FROM OLD.purge_asked_at) OR
        (OLD.purged_at IS NOT NULL AND NEW.purged_at IS DISTINCT FROM OLD.purged_at))
    EXECUTE FUNCTION refuse_new_identity();

CREATE TABLE translators (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    language_id UUID NOT NULL REFERENCES languages (id) ON DELETE RESTRICT,
    name        TEXT NOT NULL CONSTRAINT translators_name CHECK (is_visible(name)), -- a person or a team (TRA-3)
    bio         TEXT NOT NULL DEFAULT '',
    is_disabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT translators_name_unique UNIQUE (language_id, name)
);
CREATE TRIGGER translators_keep_their_language BEFORE UPDATE ON translators
    FOR EACH ROW WHEN (OLD.id <> NEW.id OR OLD.language_id <> NEW.language_id) EXECUTE FUNCTION refuse_new_identity();

-- +goose StatementBegin
CREATE FUNCTION refuse_translator_of_arabic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT FROM languages WHERE id = NEW.language_id AND tag = 'ar') THEN
        RAISE EXCEPTION 'Arabic is what is translated, and has no translators'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'arabic_has_no_translator';
    END IF;
    RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER arabic_has_no_translator BEFORE INSERT ON translators
    FOR EACH ROW EXECUTE FUNCTION refuse_translator_of_arabic();

-- One published form of a translator's work (TRA-9). A revised text is another one.
CREATE TABLE editions (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug          TEXT NOT NULL CONSTRAINT editions_slug_unique UNIQUE
        CONSTRAINT editions_slug CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    translator_id UUID NOT NULL REFERENCES translators (id) ON DELETE RESTRICT,
    source_id     UUID NOT NULL REFERENCES sources (id) ON DELETE RESTRICT,
    title         TEXT NOT NULL CONSTRAINT editions_title CHECK (is_visible(title)),
    year          SMALLINT CONSTRAINT editions_year CHECK (year BETWEEN 1000 AND 9999),
    edition       TEXT NOT NULL DEFAULT '', -- as the publisher counts: "2nd edition"
    isbn          TEXT NOT NULL DEFAULT '' CONSTRAINT editions_isbn CHECK (isbn ~ '^(97[89][0-9]{10}|[0-9]{9}[0-9X]|)$'),
    reviser       TEXT NOT NULL DEFAULT '',
    -- 'standard' is that of our 6,236 Ayahs. Another one needs a mapping (TRA-13).
    numbering     TEXT NOT NULL DEFAULT 'standard' CHECK (numbering IN ('standard', 'other')),
    state         TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'demo', 'published', 'disabled')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT editions_of_a_source UNIQUE (id, source_id) -- for permission_scope
);
CREATE INDEX idx_editions_translator_id ON editions (translator_id);
CREATE INDEX idx_editions_source_id ON editions (source_id);
CREATE TRIGGER editions_keep_what_they_are BEFORE UPDATE ON editions
    FOR EACH ROW WHEN ((OLD.id, OLD.slug, OLD.translator_id, OLD.source_id) IS DISTINCT FROM (NEW.id, NEW.slug, NEW.translator_id, NEW.source_id))
    EXECUTE FUNCTION refuse_new_identity();

-- What a Source allows us in writing (SRC-4). Never overwritten: a change is a new record
-- that names the one it follows, which then ends on the day the new one begins.
CREATE TABLE permission_records (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id                 UUID NOT NULL REFERENCES sources (id) ON DELETE RESTRICT,
    follows_id                UUID CONSTRAINT permission_records_followed_once UNIQUE,
    uses                      TEXT[] NOT NULL CONSTRAINT permission_records_uses CHECK (cardinality(uses) > 0
        AND uses <@ '{text_display, recording, audio_hosting, audio_streaming, storage}'::TEXT[]),
    whole_source              BOOLEAN NOT NULL, -- else what permission_scope names, and nothing without that
    worldwide                 BOOLEAN NOT NULL, -- else these countries. Said each time: an empty list is no answer
    countries                 TEXT[] NOT NULL CONSTRAINT permission_records_countries CHECK (countries <@ country_codes()),
    valid_from                DATE NOT NULL,
    valid_until               DATE, -- the last day
    credit                    TEXT NOT NULL CONSTRAINT permission_records_credit CHECK (is_visible(credit)),
    update_duties             TEXT NOT NULL,
    only_while_text_is_latest BOOLEAN NOT NULL, -- S15
    -- The letter itself lies in the private bucket.
    document_key              TEXT NOT NULL,
    document_name             TEXT NOT NULL CONSTRAINT permission_records_document_name CHECK (is_visible(document_name)),
    document_type             TEXT NOT NULL,
    document_bytes            BIGINT NOT NULL CHECK (document_bytes > 0),
    document_sha256           TEXT NOT NULL CHECK (document_sha256 ~ '^[0-9a-f]{64}$'),
    created_by                UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    withdrawn_at              TIMESTAMPTZ, -- at once and for good
    withdrawn_reason          TEXT NOT NULL DEFAULT '',
    withdrawn_by              UUID REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT permission_records_worldwide_or_countries CHECK (worldwide = (cardinality(countries) = 0)),
    CONSTRAINT permission_records_dates_in_order CHECK (valid_until >= valid_from),
    CONSTRAINT permission_records_withdrawal_has_a_reason CHECK (withdrawn_at IS NULL OR is_visible(withdrawn_reason)),
    CONSTRAINT permission_records_of_a_source UNIQUE (id, source_id), -- for permission_scope
    CONSTRAINT permission_records_follow_their_own FOREIGN KEY (follows_id, source_id)
        REFERENCES permission_records (id, source_id) ON DELETE RESTRICT
);
CREATE INDEX idx_permission_records_source_id ON permission_records (source_id);

-- What a record names when it is not for the whole Source.
CREATE TABLE permission_scope (
    record_id  UUID NOT NULL,
    source_id  UUID NOT NULL,
    edition_id UUID,
    reciter_id UUID, -- the slice with the Reciters adds the foreign key (reciter_id, source_id)
    CONSTRAINT permission_scope_names_one CHECK (num_nonnulls(edition_id, reciter_id) = 1),
    CONSTRAINT permission_scope_edition_once UNIQUE (record_id, edition_id),
    CONSTRAINT permission_scope_reciter_once UNIQUE (record_id, reciter_id),
    CONSTRAINT permission_scope_record FOREIGN KEY (record_id, source_id) REFERENCES permission_records (id, source_id) ON DELETE RESTRICT,
    CONSTRAINT permission_scope_same_source FOREIGN KEY (edition_id, source_id) REFERENCES editions (id, source_id) ON DELETE RESTRICT
);

-- +goose StatementBegin
CREATE FUNCTION refuse_change_of_permission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD.withdrawn_at IS NULL AND NEW.withdrawn_at IS NOT NULL THEN
            OLD.withdrawn_at := NEW.withdrawn_at;
            OLD.withdrawn_reason := NEW.withdrawn_reason;
            OLD.withdrawn_by := NEW.withdrawn_by;
        END IF;
        -- When a user is deleted, the foreign keys empty these.
        IF NEW.created_by IS NULL THEN OLD.created_by := NULL; END IF;
        IF NEW.withdrawn_by IS NULL THEN OLD.withdrawn_by := NULL; END IF;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION '% of % is refused: a permission is withdrawn, or followed by a new record', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'integrity_constraint_violation';
END
$$;

-- A record gets its scope when it is made. Later, a row more would be a wider permission.
CREATE FUNCTION refuse_later_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM permission_records WHERE id = NEW.record_id AND created_at = NOW() AND NOT whole_source) THEN
        RAISE EXCEPTION 'the scope of a permission is fixed when it is written'
            USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER permission_records_are_only_added BEFORE UPDATE OR DELETE ON permission_records
    FOR EACH ROW EXECUTE FUNCTION refuse_change_of_permission();
CREATE TRIGGER permission_scope_is_written_once BEFORE INSERT ON permission_scope
    FOR EACH ROW EXECUTE FUNCTION refuse_later_scope();
CREATE TRIGGER permission_scope_is_only_added BEFORE UPDATE OR DELETE ON permission_scope
    FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- What a law or a licence keeps out of a country (SRC-8). What has none is there everywhere.
CREATE TABLE country_blocks (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id  UUID REFERENCES sources (id) ON DELETE RESTRICT,
    edition_id UUID REFERENCES editions (id) ON DELETE RESTRICT,
    reciter_id UUID, -- the slice with the Reciters adds the foreign key
    country    TEXT NOT NULL CONSTRAINT country_blocks_country CHECK (country = ANY (country_codes())),
    reason     TEXT NOT NULL CONSTRAINT country_blocks_reason CHECK (is_visible(reason)), -- for staff only
    created_by UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT country_blocks_name_one CHECK (num_nonnulls(source_id, edition_id, reciter_id) = 1),
    CONSTRAINT country_blocks_source_once UNIQUE (source_id, country),
    CONSTRAINT country_blocks_edition_once UNIQUE (edition_id, country),
    CONSTRAINT country_blocks_reciter_once UNIQUE (reciter_id, country)
);

-- The records that allow a use on a day, in some country at least: the one place that says
-- what "in force" means (SRC-4, SRC-10). PostgreSQL puts it into the query around it, so it
-- is fast in a join: EXISTS (SELECT FROM permissions_for(...)).
--
-- p_source is the Source whose permission the use needs: that of the Edition for text_display
-- and recording, that of the Reciter for the audio. p_text_is_latest answers S15 and has no
-- standard, so that nobody forgets it: is the text the newest that passed its check, or does
-- it have the same words? What is NULL is never a yes.
CREATE FUNCTION permissions_for(p_use TEXT, p_source UUID, p_edition UUID, p_reciter UUID, p_day DATE, p_text_is_latest BOOLEAN)
RETURNS SETOF permission_records LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT r.* FROM permission_records r
    WHERE r.source_id = p_source
      AND p_use = ANY (r.uses)
      AND r.withdrawn_at IS NULL
      AND r.valid_from <= p_day AND (r.valid_until IS NULL OR p_day <= r.valid_until)
      -- One that was replaced does not come back, also when the new one is withdrawn or ends.
      AND NOT EXISTS (SELECT FROM permission_records n WHERE n.follows_id = r.id AND n.valid_from <= p_day)
      AND (r.whole_source OR EXISTS (
          SELECT FROM permission_scope s
          WHERE s.record_id = r.id
            -- A permission that names a Reciter is about that voice, and allows no text.
            AND (s.edition_id = p_edition OR (s.reciter_id = p_reciter AND p_use NOT IN ('text_display', 'recording')))))
      AND (NOT r.only_while_text_is_latest OR p_text_is_latest)
$$;

-- Those of them that allow it in this country. NULL is one that nobody knows, where only a
-- permission for the whole world counts.
CREATE FUNCTION permissions_in(p_use TEXT, p_source UUID, p_edition UUID, p_reciter UUID, p_day DATE, p_country TEXT, p_text_is_latest BOOLEAN)
RETURNS SETOF permission_records LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT r.* FROM permissions_for(p_use, p_source, p_edition, p_reciter, p_day, p_text_is_latest) r
    WHERE r.worldwide OR p_country = ANY (r.countries)
$$;

-- Whether a use is covered in a country: a record in force allows it there, and nothing
-- blocks it there. A country that is unknown (NULL, 'XX', anything that is none) is treated
-- as the strictest one (S36): one record has to allow the whole world, and there is no block at all.
CREATE FUNCTION use_covered(p_use TEXT, p_source UUID, p_edition UUID, p_reciter UUID, p_day DATE, p_country TEXT, p_text_is_latest BOOLEAN)
RETURNS BOOLEAN LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT EXISTS (
        SELECT FROM permissions_in(p_use, p_source, p_edition, p_reciter, p_day, p_country, p_text_is_latest)
    ) AND NOT EXISTS (
        SELECT FROM country_blocks b
        WHERE (b.source_id = p_source OR b.edition_id = p_edition OR b.reciter_id = p_reciter)
          AND (b.country = p_country OR (p_country = ANY (country_codes())) IS NOT TRUE)
    )
$$;

-- What ends with each record, from today on: every use of it, for everything that it is for
-- and in each of its countries, that the rule allows on its last day and no longer on the day
-- after. What another record goes on to allow does not end, and a narrower one that follows
-- hides nothing (ADM-16). Nothing here says again what a permission is: it only asks the rule.
CREATE VIEW permission_ending AS
SELECT r.id AS record_id, d.last_day, u.use, s.edition_id, s.reciter_id, c.country -- NULL: all of the Source, the whole world
FROM permission_records r
LEFT JOIN permission_records n ON n.follows_id = r.id
CROSS JOIN LATERAL (SELECT LEAST(r.valid_until, n.valid_from - 1) AS last_day) d
CROSS JOIN LATERAL unnest(r.uses) u (use)
CROSS JOIN LATERAL (
    SELECT NULL::UUID AS edition_id, NULL::UUID AS reciter_id WHERE r.whole_source
    UNION ALL SELECT p.edition_id, p.reciter_id FROM permission_scope p WHERE p.record_id = r.id
) s
CROSS JOIN LATERAL (SELECT NULL::TEXT AS country WHERE r.worldwide UNION ALL SELECT unnest(r.countries)) c
WHERE d.last_day >= catalog_today()
  AND EXISTS (SELECT FROM permissions_in(u.use, r.source_id, s.edition_id, s.reciter_id, d.last_day, c.country, r.only_while_text_is_latest) p WHERE p.id = r.id)
  AND NOT EXISTS (SELECT FROM permissions_in(u.use, r.source_id, s.edition_id, s.reciter_id, d.last_day + 1, c.country, r.only_while_text_is_latest));

-- The records as staff see them today.
CREATE VIEW permission_record_list AS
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

-- +goose Down
DROP VIEW permission_record_list;
DROP VIEW permission_ending;
DROP FUNCTION use_covered(TEXT, UUID, UUID, UUID, DATE, TEXT, BOOLEAN);
DROP FUNCTION permissions_in(TEXT, UUID, UUID, UUID, DATE, TEXT, BOOLEAN);
DROP FUNCTION permissions_for(TEXT, UUID, UUID, UUID, DATE, BOOLEAN);
DROP TABLE country_blocks, permission_scope, permission_records, editions, translators, sources, languages, installation;
DROP FUNCTION refuse_later_scope();
DROP FUNCTION refuse_change_of_permission();
DROP FUNCTION refuse_translator_of_arabic();
DROP FUNCTION refuse_new_identity();
DROP FUNCTION is_visible(TEXT);
DROP FUNCTION catalog_today();
DROP FUNCTION country_codes();
