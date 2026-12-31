-- +goose Up
-- docs/prd/bookmarks.md. Private things: every key below that ties two rows together carries
-- the owner, so the database itself refuses a link between the things of two people.

CREATE TABLE bookmarks (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    surah_id    SMALLINT NOT NULL,
    ayah_number SMALLINT NOT NULL,
    note_md     TEXT CHECK (octet_length(note_md) BETWEEN 1 AND 2048), -- as it was typed (BM-4)
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, user_id), -- what a link refers to
    FOREIGN KEY (surah_id, ayah_number) REFERENCES ayahs (surah_id, number) ON DELETE RESTRICT
);
CREATE INDEX idx_bookmarks_newest ON bookmarks (user_id, created_at DESC, id DESC);
CREATE INDEX idx_bookmarks_ayah   ON bookmarks (user_id, surah_id, ayah_number);

CREATE TABLE bookmark_categories (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id, user_id)
);
-- BM-8. With a collation of its own, since the one of the database may know only ASCII.
CREATE UNIQUE INDEX bookmark_categories_name_unique
    ON bookmark_categories (user_id, lower(name COLLATE pg_c_utf8));

CREATE TABLE bookmark_category_link (
    bookmark_id UUID NOT NULL,
    category_id UUID NOT NULL,
    user_id     UUID NOT NULL,
    PRIMARY KEY (bookmark_id, category_id),
    FOREIGN KEY (bookmark_id, user_id) REFERENCES bookmarks (id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (category_id, user_id) REFERENCES bookmark_categories (id, user_id) ON DELETE CASCADE
);
CREATE INDEX idx_bookmark_category_link_category ON bookmark_category_link (category_id, user_id);

-- +goose Down
DROP TABLE bookmark_category_link, bookmark_categories, bookmarks;
