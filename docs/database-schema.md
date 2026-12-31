# Database schema

PostgreSQL 18. The truth is `apps/api/migrations`; this page says what the tables are for and what is easy to miss. Planned tables for audio: [ADR 0002](decisions/0002-translation-integrity.md).

## Rules

- Ids are UUIDs, times `TIMESTAMPTZ`, email addresses `CITEXT` (upper and lower case are the same).
- What belongs to a user goes with the user (`ON DELETE CASCADE`), except what others still need.
- Secrets are stored as hashes: passwords with bcrypt, tokens with SHA-256 (`PRV-11`).
- Schema changes are new migrations. River keeps its own tables (`river_*`), changed by `migrate:queue` and never by us.

## Accounts

| Table | What it holds | Worth knowing |
|---|---|---|
| `users` | the account | `email_verified_at` is empty until the address is confirmed. `is_disabled` closes the account and keeps the content (`ACC-7`). Erasing somebody deletes the row; `deleted_at` is not used for it, since nothing in v1 needs a row that stays |
| `consents` | what somebody agreed to: `terms`, `privacy`, `minimum_age`, with version and time | rows are only added (`PRV-18`) |
| `refresh_sessions` | one row for each refresh token | `family_id` is one sign-in, `rotated_at` when the next token replaced it, `revoked_at` when it was ended |
| `login_attempts` | tries to sign in, by address | also for addresses without an account. `user_id` says whose it was, since an address can change hands: who has it, or else who had it last (`PRV-5`). Read backwards until the last success (`ACC-9`) |
| `email_verification_tokens`, `password_reset_tokens` | links in mails | one use, with an end |
| `email_changes` | a new address on its way | one per user. A hash is emptied when its link was used; both empty means done (`ACC-10`). An old address that was never confirmed has no hash from the beginning |

## Access

| Table | What it holds | Worth knowing |
|---|---|---|
| `permissions` | `resource:action` | written by `make seed` from `acl/catalog.go`. An entry taken out there stays here until a migration deletes it |
| `groups`, `group_permission`, `group_user` | who may do what | somebody's permissions are those of all their groups. No group is special |
| `audit_log` | what staff changed | only added to; triggers refuse `UPDATE`, `DELETE` and `TRUNCATE` (`ADM-12`), except that erasing somebody empties `actor_user_id`, and in an entry about them `subject_id` and all of `changes` but the group (`S76`); in other entries `changes` names them by the id of zeros, for which the transaction says whom it erases (`qp.erased_person`). The names of people are looked up when it is read and never written into `changes`, or a deleted account would leave one behind (`PRV-8`). The one exception are the names in the entries of listening checks and voice confirmations, which an erasing replaces by a dash, as in those tables (`S92`). `actor_user_id` is empty for the command line, and for somebody who was erased |

## What people keep and get

Private to one person each. Every query has the owner in its `WHERE`.

| Table | What it holds | Worth knowing |
|---|---|---|
| `bookmarks` | a mark on an Ayah, with a note | several on one Ayah are allowed (`BM-3`). The note is Markdown as it was typed |
| `bookmark_categories`, `bookmark_category_link` | words to sort them by | both foreign keys of a link carry `user_id`, so the database refuses to tie the things of two people together |
| `notifications` | the inbox: one row for each recipient, type and thing | what happens again changes the row (`NOT-4`). `actors` holds ids; names are looked up. Somebody erased is the id of zeros there. `updated_at` is later than every other in the same inbox: one sender at a time (`LockInbox`) |
| `notification_preferences` | emails switched on or off, by type | no row means on |
| `notification_emails` | whose turn it is to send the one email of an hour (`NOT-13`) | one row for each person and type, held by a job. `sent_at` is set before the mail goes out and emptied when the server refuses it |
| `notification_unsubscribes` | the links in emails that stop them | a hash, one person and one type. Kept 400 days |

## Copies of data, and leaving

| Table | What it holds | Worth knowing |
|---|---|---|
| `data_exports` | each time somebody asked for a copy of their data (`PRV-1`) | `ready` and `object_key` go together; the row says `expired` only when the file is gone. One is prepared at a time |
| `erasures` | somebody whose rows are gone, until the rest is gone as well | empty but for minutes. The last thing that knows the address, so no key leads to `users` |
| `present_people` (view) | whom others may see, look up and write to | leaves out who is disabled or has asked for deletion (`S89`). **A query that shows somebody to others joins this and not `users`**; a test lists those that read `users` |

A job of each day deletes what was kept long enough: attempts to sign in, sessions, tokens, notifications, requests for a copy. How long, and why, stands in `internal/personal/terms.go`.

## The Arabic text

Written by `qp content:ingest` alone.

| Table | What it holds | Worth knowing |
|---|---|---|
| `arabic_sources` | the release of Tanzil, its notice and checksums | one row. `refused_since` is set while a check fails, and then nothing of the text is served, nor before the first `checked_at`, the last check that passed. `words_sha256` is over our own words as ingested last, since two releases may run side by side |
| `surahs` | the 114 Surahs, each with its own Bismillah | a trigger refuses every change except to `name`, the name in Latin letters |
| `ayahs` | the 6,236 Ayahs, with Juz, Hizb and a fingerprint | a trigger refuses every change. `text` is without the Bismillah in front |
| `surah_meanings` | what the names mean, in the languages of the interface | `reviewed` says whether a speaker has confirmed it. Our own words: they follow `content/names` |
| `sajdah_notes` | the 15 sajdah Ayahs and the schools that do not count one | facts, no ruling. `reviewed` is for a scholar (`OQ-11`) |

## The texts of the Editions

Written by the import alone ([how](IMPORT-TEXTS.md)). Only a purge of their Source deletes them.

| Table | What it holds | Worth knowing |
|---|---|---|
| `text_versions` | one file of a publisher, and what became of it | a trigger knows which state may follow which, that each begins as `importing`, and refuses every change of what the version is. The original lies in the private bucket |
| `import_checks` | what a person had to answer, and the answer | begins without an answer, and refuses a change once the text is made |
| `segments` | what the translator wrote for one Ayah, or for several joined ones | only added, and only while the version is `building`. `runs` in a row are `raw`; the database refuses anything else, and two texts for one Ayah |
| `surah_comparisons` | what a person said of each Surah beside the publisher's own page, and at which Ayahs (S81) | the Ayahs are drawn while the version is `building` and stay. `published` needs all 114 as `same`; `same_as` names the version in which the same words were compared |

