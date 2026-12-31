-- +goose Up
-- docs/prd/notifications.md

CREATE TABLE notifications (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    type              TEXT NOT NULL, -- the list is in modules/notify/types.go
    entity_type       TEXT NOT NULL,
    entity_id         UUID NOT NULL, -- may lead to nothing: what it was about can be deleted
    -- Who did it last. Empty for the system and for somebody who is gone.
    actor_user_id     UUID REFERENCES users (id) ON DELETE SET NULL,
    actor_count       INTEGER NOT NULL DEFAULT 1 CHECK (actor_count >= 1),
    -- The latest five, newest first. Ids only: names are looked up when it is read. Somebody
    -- who was erased is the id of zeros.
    actors            UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(actors) <= 5),
    data              JSONB NOT NULL DEFAULT '{}',
    seen_at           TIMESTAMPTZ,
    read_at           TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- NOT-4: one row for each of these; whatever comes later changes it.
    CONSTRAINT notifications_key UNIQUE (recipient_user_id, type, entity_type, entity_id),
    CONSTRAINT notifications_not_to_oneself CHECK (actor_user_id <> recipient_user_id)
);
CREATE INDEX idx_notifications_newest ON notifications (recipient_user_id, updated_at DESC, id DESC);
CREATE INDEX idx_notifications_unread ON notifications (recipient_user_id, updated_at DESC, id DESC) WHERE read_at IS NULL;
CREATE INDEX idx_notifications_actor  ON notifications (actor_user_id);

-- NOT-12. No row means that emails are on.
CREATE TABLE notification_preferences (
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    type       TEXT NOT NULL,
    email      BOOLEAN NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, type)
);

-- NOT-13: whose turn it is to send the one email of an hour. The job that holds the row may
-- send. sent_at is set before the mail goes out and emptied when the server refuses it, so
-- that a worker which dies in between counts as "sent": rather none than two.
CREATE TABLE notification_emails (
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    type       TEXT NOT NULL,
    job_id     BIGINT NOT NULL,
    claimed_at TIMESTAMPTZ NOT NULL,
    sent_at    TIMESTAMPTZ,
    PRIMARY KEY (user_id, type)
);

-- NOT-14: what the link in an email may do, which is to switch off this type for this person.
CREATE INDEX idx_notification_emails_job ON notification_emails (job_id);

CREATE TABLE notification_unsubscribes (
    token_hash TEXT PRIMARY KEY,
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    type       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notification_unsubscribes_user_id ON notification_unsubscribes (user_id);

-- +goose Down
DROP TABLE notification_unsubscribes, notification_emails, notification_preferences, notifications;
