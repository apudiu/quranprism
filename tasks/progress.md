# Progress Dashboard

Live index of all work in this repo — single source of truth for "where are we / what's next".
Rules + lifecycle: `tasks/README.md`. Keep terse. No historical log: shipped work folds into Project State and its per-task file is deleted.

_Last updated: 2027-01-01 · apu@laptop_

## Project State

Current working reality of the repo (what is built + committed unless noted).

- **Product** (`f1d9738`): the PRD is complete, 18 domain files in `docs/prd/`; what was settled without the owner is in `docs/prd/SETTLED.md`.
- **Foundation** (`a591062` on `work/v1`): the newest versions in one catalog, Solid 2, typed API (Huma) and client (Orval), shared components `packages/ui`, `packages/start`, admin app with sign-in and `/design`, Makefile, CI.
- **Accounts and access** (`a591062`): sign-in as the PRD asks, permissions and groups, append-only audit log, `qp admin:grant`; the last administrator cannot be locked out.
- **Quran text** (`0b11721`): Tanzil Uthmani 1.1 pinned, ingested, checked daily and in every answer; Surahs, Ayahs, Juz, sajdah marks as public routes; worker and scheduler run River jobs.
- **Files and media** (`b8d423d`): two S3 buckets with separate keys for API and worker, SeaweedFS in development; the worker measures MP3s with ffmpeg and never changes them.
- **Web app base** (`c540831`): rendered on the server, five UI languages, right to left, green and gold (W10), installable, place for the player; Surahs from a stand-in until C7. `packages/app` holds what web and admin share.
- **Sources, permissions, languages, Translators, Editions, country blocks** (`2f4dcf3`): module `catalog`, 37 operations for staff, the one rule of permission in SQL, purging, `CATALOG_MODE`. After an update: `make migrate` and `make seed`.
- **Core of the player** (`143838d`): `packages/player`, decides what is heard next, without sound, page or network; 167 tests, `bun run test:long` for the long random ones.
- **Personal data, bookmarks, notifications** (`c69d859`): `internal/personal` (what is kept of people, exported and erased), modules `bookmark` and `notify`, emails in five languages with one click to stop them. After an update: `make migrate`.
- **Admin pages of the catalog** (`39bfd53`): Sources and what they allow today, permissions, purging, languages, Translators, Editions, country blocks.
- **Import of the texts** (`b03005f`): files of publishers taken without changing a letter, questions for everything uncertain, a person compares each Surah, publishing, comparing versions, a nightly check.
- **Pages of an account** (`b110d93`): sign-up, sign-in, links from mails, settings, in five languages.
- **Sound in the browser** (`7dc2153`): recorded and measured in Chrome and WebKit, lock screen, one tab at a time, a guide for the test on an iPhone.
- **Reciters and their files** (`91f5cf1`): module `recitation`, one file or a zip of a whole Surah, measured by the worker, which text was read and how we know, voices confirmed, listening checks. After an update: `make migrate`.
- **Admin pages of the texts** (`753030f`): import, every question with its place marked, comparing Surahs, publishing and withdrawing, two versions side by side.
- **Copy of one's data and deletion of an account** (`3652782`): module `privacy`, a zip to fetch while signed in, 30 days to change one's mind, one daily job that erases and cleans, `qp user:export` and `user:erase` for staff. The pages come with W3b. After an update: `make migrate`.
- **What may be heard** (`a194148`): one rule in SQL (`offered_recitation`, `blocked_in`), audio check with findings, publishing and withdrawing a Surah, a look every 2 minutes for what ended, `qp check:catalog` every night. Nobody can listen yet: C7 and W2. After an update: `make migrate`.

## Active Tasks

Copy `_TEMPLATE.md` → `tasks/<id>-<slug>.md` to start; assign next free `T-NNN`.

| ID | Task | Status | Owner/Machine | File |
|----|------|--------|---------------|------|
| T-004 | All of v1 (big work, branch `work/v1`) | in progress | apu@laptop | [T-004-v1.md](./T-004-v1.md) |

## Planned (backlog)

Ordered. Promote to Active when started.

- [ ] Quran Foundation developer registration (needed to stream Arabic audio, demo included)
- [ ] Legal: privacy policy, terms, data protection assessment, donation setup, EU user-content duties
- [ ] NATS-WS gateway client-facing wiring (consumed by notifications inbox / sync sessions)
- [ ] Admin API: Sources + permissions, Language/Translator/Edition/Reciter, hosted and streamed audio, audio checks, reports queue (`ADM-*`)
- [ ] Quick listen: guest setup, reciter picker, browse/search, shareable links (`LSN-*`)
- [ ] User API: Playlists (per-Surah Reciter selection, language stack, volume mix)
- [ ] Playback: passages, pauses, loudness, repeat, sleep timer, device-local resume; opt-in sync and history (`PB-*`, `PRV-19`)
- [ ] Sharing: direct by email + public links + report link
- [ ] Web app listening UI + admin app catalog UI
- [ ] i18n framework with right-to-left; UI in every launch audio language plus Bengali (`LOC-*`)
- [ ] Donate, Sponsors and public Sources pages (`FUN-*`, `SRC-9`)
- [ ] k8s deploy wiring (`infra/k8s/`)
- [ ] **Private demo, then permission letters** (after v1 is built, before public launch): `SRC-16` to `SRC-19`; send demo link to QuranEnc, King Fahd Complex, Greentech Apps Foundation, IslamInSpanish. Questions listed in `docs/prd/sources.md`
- [ ] _v2_: comments + access requests, public profiles, collaboration + sync listening, offline, native apps

## Deferred

| Task | Why | Resume trigger | File |
|------|-----|----------------|------|
| iPhone background-audio prototype (`PB-27`) | No iPhone available; other work first | An iPhone to borrow, or public launch getting close. Until then keep the playback method swappable (separate files or one continuous stream) | — |

## Notes / Gotchas

Durable cross-task warnings. Prune when obsolete.

- `bunfig.toml` must NOT set `[install.lockfile] print = "yarn"` (regenerates `yarn.lock`, violates Bun-only rule).
- k8s api probes hit `/hc` — keep `cmd/api`'s health route named `/hc`.
- **Env vars per workspace, never inline in compose**: each `apps/<name>/` owns `.env.dev` / `.env.stg` / `.env.live`. compose `env_file:` references them; postgres shares `apps/api/.env.dev` (DATABASE_URL encodes the same creds). Adding a new env key = edit the three `apps/<workspace>/.env.*` files, not `docker-compose.yml`.
