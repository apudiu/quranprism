-- +goose Up
-- What somebody agreed to, in which version, and when (PRV-18, PRV-20). Rows are only
-- added: a new version, or agreeing again after taking it back, is a new row.
CREATE TABLE consents (
    id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id  UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind     TEXT NOT NULL, -- 'terms', 'privacy', 'minimum_age'
    version  TEXT NOT NULL,
    given_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_consents_user_id ON consents (user_id, kind, given_at DESC);

-- +goose Down
DROP TABLE consents;
