-- +goose Up
-- S92, PRV-5: the name of somebody of ours who listened to a recording or confirmed a voice goes
-- with their account. That it was done, when and what stays, and it still counts. In place of
-- the name stands a dash, which no name equals.

CREATE FUNCTION is_erasing() RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT COALESCE(current_setting('qp.erased_person', TRUE), '') ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
$$;

-- The one change that these tables let through beside what they knew: the name and nothing with
-- it, in a transaction that says whom it erases (personal.All.Erase).
CREATE FUNCTION only_forgets_the_name(p_old JSONB, p_new JSONB, p_column TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT is_erasing() AND p_new ->> p_column = '–' AND p_new - p_column = p_old - p_column
$$;

-- What was recorded for us is signed by the narrator. That name belongs to the letter (S66).
DROP TRIGGER voice_confirmations_are_only_added ON voice_confirmations;
CREATE TRIGGER voice_confirmations_are_only_added BEFORE DELETE ON voice_confirmations FOR EACH ROW EXECUTE FUNCTION refuse_change_of_permission();
CREATE TRIGGER voice_confirmations_are_only_withdrawn BEFORE UPDATE ON voice_confirmations FOR EACH ROW
    WHEN (OLD.commissioned OR NOT only_forgets_the_name(to_jsonb(OLD), to_jsonb(NEW), 'confirmed_by')) EXECUTE FUNCTION refuse_change_of_permission();
DROP TRIGGER listening_checks_are_only_added ON listening_checks;
CREATE TRIGGER listening_checks_are_only_added BEFORE INSERT OR DELETE ON listening_checks FOR EACH ROW EXECUTE FUNCTION keep_listening_check();
CREATE TRIGGER listening_checks_are_only_withdrawn BEFORE UPDATE ON listening_checks FOR EACH ROW
    WHEN (NOT only_forgets_the_name(to_jsonb(OLD), to_jsonb(NEW), 'listened_by')) EXECUTE FUNCTION keep_listening_check();

-- The audit log has the same names, in the entries about these rows.
CREATE FUNCTION audit_changes_without_name(p_subject TEXT, p_changes JSONB) RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN p_subject = 'listening_check' AND p_changes ? 'listened_by' THEN jsonb_set(p_changes, '{listened_by,to}', '"–"')
        WHEN p_subject = 'voice_confirmation' AND p_changes ? 'confirmed_by' AND p_changes #>> '{commissioned,to}' = 'false' THEN jsonb_set(p_changes, '{confirmed_by,to}', '"–"')
        ELSE p_changes
    END
$$;

-- As before, and with these names.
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
        IF is_erasing() THEN
            OLD.changes := replace(OLD.changes::TEXT, current_setting('qp.erased_person'), '00000000-0000-0000-0000-000000000000')::JSONB;
            IF NEW.changes = audit_changes_without_name(OLD.subject_type, OLD.changes) THEN
                OLD.changes := NEW.changes;
            END IF;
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
DROP TRIGGER voice_confirmations_are_only_withdrawn ON voice_confirmations;
DROP TRIGGER voice_confirmations_are_only_added ON voice_confirmations;
CREATE TRIGGER voice_confirmations_are_only_added BEFORE UPDATE OR DELETE ON voice_confirmations FOR EACH ROW EXECUTE FUNCTION refuse_change_of_permission();
DROP TRIGGER listening_checks_are_only_withdrawn ON listening_checks;
DROP TRIGGER listening_checks_are_only_added ON listening_checks;
CREATE TRIGGER listening_checks_are_only_added BEFORE INSERT OR UPDATE OR DELETE ON listening_checks FOR EACH ROW EXECUTE FUNCTION keep_listening_check();
DROP FUNCTION audit_changes_without_name(TEXT, JSONB);
DROP FUNCTION only_forgets_the_name(JSONB, JSONB, TEXT);
DROP FUNCTION is_erasing();
