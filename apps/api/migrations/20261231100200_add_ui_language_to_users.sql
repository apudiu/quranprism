-- +goose Up
-- ACC-6, LOC-4. A BCP 47 tag; which ones there are is the API's to say, since the list
-- grows with every language the interface is translated into.
ALTER TABLE users ADD COLUMN ui_language TEXT NOT NULL DEFAULT 'en';
UPDATE users SET avatar_url = NULL WHERE avatar_url = '';

-- +goose Down
ALTER TABLE users DROP COLUMN ui_language;
