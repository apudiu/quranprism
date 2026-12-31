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
| `users` | the account | `email_verified_at` is empty until the address is confirmed. `is_disabled` closes the account and keeps the content (`ACC-7`). `deleted_at` leaves the row as a stone for what refers to it, without personal data (`PRV-7`) |
| `consents` | what somebody agreed to: `terms`, `privacy`, `minimum_age`, with version and time | rows are only added (`PRV-18`) |
| `refresh_sessions` | one row for each refresh token | `family_id` is one sign-in, `rotated_at` when the next token replaced it, `revoked_at` when it was ended |
| `login_attempts` | tries to sign in, by address | also for addresses without an account. Read backwards until the last success (`ACC-9`) |
| `email_verification_tokens`, `password_reset_tokens` | links in mails | one use, with an end |
| `email_changes` | a new address on its way | one per user. A hash is emptied when its link was used; both empty means done (`ACC-10`). An old address that was never confirmed has no hash from the beginning |

## Access

| Table | What it holds | Worth knowing |
|---|---|---|
| `permissions` | `resource:action` | written by `make seed` from `acl/catalog.go`. An entry taken out there stays here until a migration deletes it |
| `groups`, `group_permission`, `group_user` | who may do what | somebody's permissions are those of all their groups. No group is special |
| `audit_log` | what staff changed | only added to; triggers refuse `UPDATE`, `DELETE` and `TRUNCATE` (`ADM-12`), except that the foreign key empties `actor_user_id` when the row of a user is deleted. The names of people are looked up when it is read and never written into `changes`, or a deleted account would leave one behind (`PRV-8`). `actor_user_id` is empty for the command line. A deleted account (`deleted_at`) stays in it as an id, because its row in `users` stays |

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
| `text_versions` | one file of a publisher, and what became of it | a trigger knows which state may follow which, and refuses every change of what the version is. The original lies in the private bucket |
| `import_checks` | what a person had to answer, and the answer | refuses a change once the text is made |
| `segments` | what the translator wrote for one Ayah, or for several joined ones | only added, and only while the version is `building`. `runs` in a row are `raw`; the database refuses anything else, and two texts for one Ayah |

## Not done yet

Nothing deletes old rows of `login_attempts`, `refresh_sessions` and the tokens. It belongs to the first recurring jobs.
