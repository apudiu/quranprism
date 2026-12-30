-- +goose Up
-- A sign-in is a family of refresh tokens: each refresh adds the next one. An old token
-- that shows up again was stolen or the new one was, and then the whole family ends.
ALTER TABLE refresh_sessions
    ADD COLUMN family_id  UUID,
    ADD COLUMN rotated_at TIMESTAMPTZ,
    -- An address is never joined to a user record (PRV-16).
    DROP COLUMN ip;
UPDATE refresh_sessions SET family_id = id;
ALTER TABLE refresh_sessions ALTER COLUMN family_id SET NOT NULL;
CREATE INDEX idx_refresh_family_id ON refresh_sessions (family_id);

-- +goose Down
ALTER TABLE refresh_sessions
    DROP COLUMN family_id,
    DROP COLUMN rotated_at,
    ADD COLUMN ip INET;
