-- +goose Up
-- S76: when somebody is erased, the log also forgets that they were acted on.

-- What the change was, without what it says of the person. Named one by one, so that whatever
-- is written there later goes unless somebody adds it here.
CREATE FUNCTION audit_changes_of_nobody(changes JSONB) RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
    SELECT NULLIF(jsonb_strip_nulls(jsonb_build_object('group_id', changes -> 'group_id')), '{}')
$$;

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

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION refuse_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        OLD.actor_user_id := NULL;
        IF NEW IS NOT DISTINCT FROM OLD THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION '% of % is refused: it is append-only', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'restrict_violation';
END
$$;
-- +goose StatementEnd
DROP FUNCTION audit_changes_of_nobody(JSONB);
