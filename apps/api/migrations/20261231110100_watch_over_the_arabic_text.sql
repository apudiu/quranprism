-- +goose Up
-- The check covers all tables of the text, and a check that did not run is seen.
ALTER TABLE arabic_sources
    -- Over our own words (names in Latin letters, meanings, sajdah notes) as they were
    -- ingested last. A process of another release has other words in its files, and still can
    -- tell whether the tables are as somebody meant them.
    ADD COLUMN words_sha256  TEXT NOT NULL DEFAULT '',
    ADD COLUMN checked_at    TIMESTAMPTZ, -- the last check that passed
    ADD COLUMN overdue_since TIMESTAMPTZ; -- staff were told that there was none for too long

-- +goose Down
ALTER TABLE arabic_sources DROP COLUMN words_sha256, DROP COLUMN checked_at, DROP COLUMN overdue_since;
