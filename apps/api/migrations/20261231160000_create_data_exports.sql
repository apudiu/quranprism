-- +goose Up
-- docs/prd/privacy.md: the copy of one's own data (PRV-1), and leaving (PRV-4, PRV-5).

-- Whom others can see, share with and write to. Whoever is barred, or has asked to be deleted,
-- is not there for anybody else (S89). **Every query that shows somebody to others, or looks
-- somebody up for them, joins this and not users.**
CREATE VIEW present_people AS
SELECT id, name, email, ui_language, email_verified_at
FROM users
WHERE NOT is_disabled AND deletion_requested_at IS NULL AND deleted_at IS NULL;

CREATE INDEX idx_users_leaving ON users (deletion_requested_at, id) WHERE deletion_requested_at IS NOT NULL;

-- One row for each time that somebody asked. The file lies in the private bucket under the key
-- of a row that is ready; a file that no such row names is removed (privacy.Service).
CREATE TABLE data_exports (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    state        TEXT NOT NULL DEFAULT 'preparing' CHECK (state IN ('preparing', 'ready', 'failed', 'expired')),
    requested_at TIMESTAMPTZ NOT NULL,
    ready_at     TIMESTAMPTZ,
    expires_at   TIMESTAMPTZ,
    bytes        BIGINT,
    object_key   TEXT,
    CONSTRAINT data_exports_has_a_file CHECK ((state = 'ready') = (object_key IS NOT NULL)),
    CONSTRAINT data_exports_says_until_when CHECK (object_key IS NULL OR ready_at IS NOT NULL AND expires_at IS NOT NULL AND bytes IS NOT NULL)
);
CREATE UNIQUE INDEX data_exports_one_at_a_time ON data_exports (user_id) WHERE state = 'preparing';
CREATE INDEX idx_data_exports_user_id ON data_exports (user_id, requested_at DESC);

-- Somebody whose rows are gone, until what lies outside of the database is gone as well and the
-- last mail is out. Then this row goes too, and nobody knows the address any more. No key leads
-- to users: that row is not there.
CREATE TABLE erasures (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL,
    email       CITEXT NOT NULL,
    ui_language TEXT NOT NULL,
    export_ids  UUID[] NOT NULL,
    erased_at   TIMESTAMPTZ NOT NULL
);

-- Whose attempt it was: an address changes hands, and somebody who has a new one still had the
-- old. None for an address that nobody has, or had in the last weeks.
ALTER TABLE login_attempts ADD COLUMN user_id UUID REFERENCES users (id) ON DELETE CASCADE;
UPDATE login_attempts a SET user_id = u.id FROM users u WHERE u.email = a.email;
CREATE INDEX idx_login_attempts_user_id ON login_attempts (user_id) WHERE user_id IS NOT NULL;

-- For the cleaning of each day.
CREATE INDEX idx_login_attempts_created_at ON login_attempts (created_at);
CREATE INDEX idx_refresh_expires_at ON refresh_sessions (expires_at);
CREATE INDEX idx_refresh_revoked_at ON refresh_sessions (revoked_at) WHERE revoked_at IS NOT NULL;

-- PRV-8: what was changed can name staff as well, such as "decided_by" of a Source. Whoever is
-- erased (qp.erased_person, set for that one transaction) becomes the id of zeros there.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION refuse_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    erased TEXT := current_setting('qp.erased_person', TRUE);
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.actor_user_id IS NULL THEN
            OLD.actor_user_id := NULL;
        END IF;
        IF OLD.subject_type = 'user' AND NEW.subject_id IS NULL AND OLD.subject_id IS NOT NULL THEN
            OLD.subject_id := NULL;
            OLD.changes := audit_changes_of_nobody(OLD.changes);
        END IF;
        IF erased ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
            OLD.changes := replace(OLD.changes::TEXT, erased, '00000000-0000-0000-0000-000000000000')::JSONB;
        END IF;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION '% of % is refused: it is append-only', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'restrict_violation';
END
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION refuse_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.actor_user_id IS NULL THEN
            OLD.actor_user_id := NULL;
        END IF;
        IF OLD.subject_type = 'user' AND NEW.subject_id IS NULL AND OLD.subject_id IS NOT NULL THEN
            OLD.subject_id := NULL;
            OLD.changes := audit_changes_of_nobody(OLD.changes);
        END IF;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION '% of % is refused: it is append-only', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'restrict_violation';
END
$$;
-- +goose StatementEnd
DROP INDEX idx_refresh_revoked_at, idx_refresh_expires_at, idx_login_attempts_created_at;
ALTER TABLE login_attempts DROP COLUMN user_id;
DROP TABLE erasures, data_exports;
DROP INDEX idx_users_leaving;
DROP VIEW present_people;
