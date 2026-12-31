-- name: LockInbox :exec
-- One sender at a time for each recipient, until the end of the transaction. So a line that is
-- later in time can never be seen before an earlier one, and "all up to here" is all there was.
-- A statement of its own: SendNotification has to look at the inbox and the clock after it.
SELECT pg_advisory_xact_lock(hashtextextended('inbox:' || sqlc.arg('recipient')::UUID::TEXT, 0));

-- name: SendNotification :one
-- Only after LockPeople and LockInbox.
-- NOT-4 in one statement: the unique key lets the first one insert, and others change its row.
-- Somebody who acts again moves to the front and is not counted again, as long as they are among
-- the five that are kept. The time is later than that of every other line in the inbox, even
-- when the clock was set back.
WITH t AS (
    SELECT GREATEST(clock_timestamp(), MAX(updated_at) + INTERVAL '1 microsecond')::TIMESTAMPTZ AS now
    FROM notifications WHERE recipient_user_id = sqlc.arg('recipient')
)
INSERT INTO notifications AS n (recipient_user_id, type, entity_type, entity_id, actor_user_id, actors, data, created_at, updated_at)
SELECT sqlc.arg('recipient'), sqlc.arg('type'), sqlc.arg('entity_type'), sqlc.arg('entity_id'), sqlc.narg('actor')::UUID,
       array_remove(ARRAY[sqlc.narg('actor')::UUID], NULL), sqlc.arg('data'), t.now, t.now
FROM t
ON CONFLICT ON CONSTRAINT notifications_key DO UPDATE
SET actor_user_id = EXCLUDED.actor_user_id,
    actor_count   = n.actor_count + CASE WHEN EXCLUDED.actors <@ n.actors THEN 0 ELSE 1 END,
    actors        = (EXCLUDED.actors || CASE WHEN EXCLUDED.actor_user_id IS NULL THEN n.actors
                                             ELSE array_remove(n.actors, EXCLUDED.actor_user_id) END)[1:5],
    data          = EXCLUDED.data,
    seen_at       = NULL,
    read_at       = NULL,
    updated_at    = EXCLUDED.updated_at
RETURNING id;

-- name: ListNotifications :many
-- The latest change first (NOT-6), from the one behind the cursor on.
SELECT id, type, entity_type, entity_id, actor_count, actors, data, seen_at, read_at, created_at, updated_at
FROM notifications
WHERE recipient_user_id = sqlc.arg('recipient')
  AND (NOT sqlc.arg('only_unread')::BOOLEAN OR read_at IS NULL)
  AND (sqlc.narg('before')::TIMESTAMPTZ IS NULL
       OR (updated_at, id) < (sqlc.narg('before')::TIMESTAMPTZ, sqlc.narg('before_id')::UUID))
ORDER BY updated_at DESC, id DESC
LIMIT sqlc.arg('max_rows');

-- name: NotificationsChangedSince :one
SELECT EXISTS (
    SELECT 1 FROM notifications WHERE recipient_user_id = sqlc.arg('recipient') AND updated_at > sqlc.arg('since')
)::BOOLEAN AS changed;

-- name: ListActorNames :many
-- Whoever is gone, leaving or disabled has no name here.
SELECT id, name FROM present_people WHERE id = ANY (sqlc.arg('ids')::UUID[]);

-- name: CountUnreadNotifications :one
SELECT COUNT(*) FROM notifications WHERE recipient_user_id = $1 AND read_at IS NULL;

-- name: MarkNotificationRead :execrows
UPDATE notifications
SET read_at = COALESCE(read_at, NOW()), seen_at = COALESCE(seen_at, NOW())
WHERE id = sqlc.arg('id') AND recipient_user_id = sqlc.arg('recipient');

-- name: MarkNotificationsRead :exec
-- Only those that had come when the page was read: a later one was never shown.
UPDATE notifications
SET read_at = NOW(), seen_at = COALESCE(seen_at, NOW())
WHERE recipient_user_id = sqlc.arg('recipient') AND read_at IS NULL AND updated_at <= sqlc.arg('up_to');

-- name: MarkNotificationsSeen :exec
UPDATE notifications
SET seen_at = NOW()
WHERE recipient_user_id = sqlc.arg('recipient') AND seen_at IS NULL AND updated_at <= sqlc.arg('up_to');

-- name: ListNotificationPreferences :many
SELECT type, email FROM notification_preferences WHERE user_id = $1;

-- name: SetNotificationPreference :execrows
-- No row: this person is gone. The lock waits for whoever is just erasing them.
INSERT INTO notification_preferences (user_id, type, email)
SELECT u.id, sqlc.arg('type'), sqlc.arg('email') FROM users u WHERE u.id = sqlc.arg('user_id') FOR KEY SHARE
ON CONFLICT (user_id, type) DO UPDATE SET email = EXCLUDED.email, updated_at = NOW();

-- name: GetNotificationForEmail :one
-- With the state of now, not of the moment when the job was queued. welcome: this account
-- gets emails at all, and still wants those of this type.
SELECT n.type, n.entity_id, n.recipient_user_id, (n.read_at IS NOT NULL)::BOOLEAN AS is_read,
       u.email, u.ui_language,
       (u.email_verified_at IS NOT NULL AND EXISTS (SELECT FROM present_people h WHERE h.id = u.id)
        AND NOT EXISTS (SELECT 1 FROM notification_preferences p
                        WHERE p.user_id = u.id AND p.type = n.type AND NOT p.email))::BOOLEAN AS welcome,
       COALESCE(a.name, '')::TEXT AS actor_name
FROM notifications n
JOIN users u ON u.id = n.recipient_user_id
LEFT JOIN present_people a ON a.id = n.actor_user_id
WHERE n.id = $1;

-- name: ClaimNotificationEmail :execrows
-- One row means: this job may send now, and only now. It may not when a mail of this type went
-- out within the hour, when another job is still trying, or when nobody knows whether this
-- very job has sent it already. A job that never came back loses its turn after three hours.
INSERT INTO notification_emails AS e (user_id, type, job_id, claimed_at, sent_at)
VALUES (sqlc.arg('user_id'), sqlc.arg('type'), sqlc.arg('job_id'), clock_timestamp(), clock_timestamp())
ON CONFLICT (user_id, type) DO UPDATE
SET job_id     = EXCLUDED.job_id,
    claimed_at = CASE WHEN e.job_id = EXCLUDED.job_id THEN e.claimed_at ELSE clock_timestamp() END,
    sent_at    = clock_timestamp()
WHERE CASE WHEN e.sent_at IS NULL
           THEN e.job_id = EXCLUDED.job_id OR e.claimed_at < clock_timestamp() - INTERVAL '3 hours'
           ELSE e.job_id <> EXCLUDED.job_id AND e.sent_at < clock_timestamp() - INTERVAL '1 hour' END;

-- name: NotificationEmailSent :exec
-- The hour counts from when it was really out.
UPDATE notification_emails SET sent_at = clock_timestamp()
WHERE user_id = sqlc.arg('user_id') AND type = sqlc.arg('type') AND job_id = sqlc.arg('job_id');

-- name: NotificationEmailFailed :exec
-- The job keeps its turn and tries again.
UPDATE notification_emails SET sent_at = NULL
WHERE user_id = sqlc.arg('user_id') AND type = sqlc.arg('type') AND job_id = sqlc.arg('job_id');

-- name: ReturnNotificationEmail :exec
-- The job is over and has sent nothing: the next one may at once. A row with sent_at stays,
-- because that mail is out, or may be.
DELETE FROM notification_emails WHERE job_id = $1 AND sent_at IS NULL;

-- name: CreateUnsubscribe :exec
INSERT INTO notification_unsubscribes (token_hash, user_id, type) VALUES ($1, $2, $3);

-- name: GetUnsubscribe :one
SELECT s.user_id, s.type, u.ui_language
FROM notification_unsubscribes s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = $1;

-- name: DeleteOldNotifications :execrows
DELETE FROM notifications WHERE id IN (
    SELECT id FROM notifications WHERE updated_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: DeleteReadNotifications :execrows
DELETE FROM notifications WHERE id IN (
    SELECT id FROM notifications WHERE read_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: DeleteOldNotificationEmails :execrows
DELETE FROM notification_emails WHERE (user_id, type) IN (
    SELECT user_id, type FROM notification_emails
    WHERE claimed_at < @before::TIMESTAMPTZ AND COALESCE(sent_at, claimed_at) < @before::TIMESTAMPTZ
    LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: DeleteOldUnsubscribes :execrows
DELETE FROM notification_unsubscribes WHERE token_hash IN (
    SELECT token_hash FROM notification_unsubscribes WHERE created_at < @before::TIMESTAMPTZ LIMIT @at_most FOR UPDATE SKIP LOCKED);

-- name: DeleteNotificationsOfUser :exec
DELETE FROM notifications WHERE recipient_user_id = $1;

-- name: ForgetNotificationActor :exec
-- In what others have received the person becomes nobody, and stays counted.
UPDATE notifications
SET actor_user_id = NULLIF(actor_user_id, sqlc.arg('user_id')::UUID),
    actors        = array_replace(actors, sqlc.arg('user_id')::UUID, '00000000-0000-0000-0000-000000000000')
WHERE sqlc.arg('user_id')::UUID = ANY (actors) OR actor_user_id = sqlc.arg('user_id')::UUID;

-- name: DeleteNotificationPreferencesOfUser :exec
DELETE FROM notification_preferences WHERE user_id = $1;

-- name: DeleteNotificationEmailsOfUser :exec
DELETE FROM notification_emails WHERE user_id = $1;

-- name: DeleteUnsubscribesOfUser :exec
DELETE FROM notification_unsubscribes WHERE user_id = $1;

-- name: ExportNotifications :many
SELECT id, type, entity_type, entity_id, actor_count, actors, data, seen_at, read_at, created_at, updated_at
FROM notifications
WHERE recipient_user_id = @recipient
ORDER BY created_at, id
LIMIT @max_rows OFFSET @skip;
