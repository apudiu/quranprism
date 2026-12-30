-- +goose Up
-- ACC-10: a new address counts once both the old and the new one have confirmed it. A
-- hash is emptied when its link was used. At most one change per user is under way.
CREATE TABLE email_changes (
    user_id        UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    new_email      CITEXT NOT NULL,
    old_token_hash TEXT,
    new_token_hash TEXT,
    expires_at     TIMESTAMPTZ NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT email_changes_old_token_hash_unique UNIQUE (old_token_hash),
    CONSTRAINT email_changes_new_token_hash_unique UNIQUE (new_token_hash)
);

-- +goose Down
DROP TABLE email_changes;
