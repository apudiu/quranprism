-- +goose Up
-- ACC-9 counts failures in a row, so the check reads successful attempts as well.
DROP INDEX idx_login_attempts_recent_failed;
CREATE INDEX idx_login_attempts_email_created_at ON login_attempts (email, created_at DESC);
ALTER TABLE login_attempts DROP COLUMN ip; -- PRV-16

-- +goose Down
DROP INDEX idx_login_attempts_email_created_at;
ALTER TABLE login_attempts ADD COLUMN ip INET;
CREATE INDEX idx_login_attempts_recent_failed
    ON login_attempts (email, created_at)
    WHERE succeeded = FALSE;
