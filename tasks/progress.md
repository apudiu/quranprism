# Progress Dashboard

Live index of all work in this repo — single source of truth for "where are we / what's next".
Rules + lifecycle: see `CLAUDE.md` → **Progress tracking**. Keep terse. No historical log: shipped work folds into Project State and its per-task file is deleted.

_Last updated: 2026-12-31 · apu@laptop_

## Project State

Current working reality of the repo (what is built + committed unless noted).

- **Initial scaffold** (`e202d0c` on `origin/main`) — polyglot monorepo; container/volume prefix `qp`; compose dev stack healthy locally.
- **PRDs revised 2026-12-31** — 18 domain files in `docs/prd/`. No paid tier; donations only. Guests listen without an account; quick listen is the main flow. Purity model is Edition, frozen text version, segment, recording (ADR-0002). Arabic text from Tanzil. Comments, access requests, profiles, collaboration, offline and native apps moved to v2.
- **API spine + User & Auth** (`cf32070`, `a61d9b6` on `origin/dev`) — fx-composed modular monolith; platform layer (config/logger/db/cache/pubsub/queue/mailer/jwt) + transport (envelope, typed-error map, middleware: request_id/slog/CORS/recoverer/redis-Lua ratelimit/AuthRequired/EmailVerifiedRequired); `acl`/`user`/`auth` modules; `/v1/auth/*` + `/v1/me*` live; HttpOnly refresh cookie scoped to `/v1/auth`; ACL boot seed (22 perms, 3 system groups) idempotent; ADR-0001 covers the durable decisions; per-workspace `.env.{dev,stg,live}` adopted.
- **Docs site** — mkdocs-material via `docker compose --profile docs up docs` → http://localhost:8000.

## Active Tasks

Copy `_TEMPLATE.md` → `tasks/<id>-<slug>.md` to start; assign next free `T-NNN`.

| ID | Task | Status | Owner/Machine | File |
|----|------|--------|---------------|------|
| T-002 | ACL middleware + admin CRUD + `qp` CLI + audit log | in review | apu@laptop | [T-002-acl-and-admin.md](./T-002-acl-and-admin.md) |
| T-003 | Project foundation: rules, versions, Solid 2, typed client | in progress | apu@laptop | [T-003-project-foundation.md](./T-003-project-foundation.md) |
| T-004 | All of v1 (big work, branch `work/v1`) | in progress | apu@laptop | [T-004-v1.md](./T-004-v1.md) |

## Planned (backlog)

Ordered. Promote to Active when started.

- ~~Full ACL middleware + admin endpoints for groups/permissions CRUD~~ — promoted to T-002
- [ ] Quran Foundation developer registration (needed to stream Arabic audio, demo included)
- [ ] Legal: privacy policy, terms, data protection assessment, donation setup, EU user-content duties
- [ ] River workers: data-export, post-grace user hard-delete, login-attempt prune cron
- [ ] Notifications module (in-app inbox + SES email, one notice per entity)
- [ ] NATS-WS gateway client-facing wiring (consumed by notifications inbox / sync sessions)
- [ ] Arabic ingest: pinned Tanzil Uthmani v1.1, per-Ayah checksums, Bismillah as own item, 15 sajdah marks, Juz/Hizb (`CON-*`)
- [ ] Translation ingest: Editions, frozen text versions, segments, import check, version comparison (`TRA-*`, ADR-0002)
- [ ] Admin API: Sources + permissions, Language/Translator/Edition/Reciter, hosted and streamed audio, audio checks, reports queue (`ADM-*`)
- [ ] Quick listen: guest setup, reciter picker, browse/search, shareable links (`LSN-*`)
- [ ] User API: Playlists (per-Surah Reciter selection, language stack, volume mix)
- [ ] Playback: passages, pauses, loudness, repeat, sleep timer, device-local resume; opt-in sync and history (`PB-*`, `PRV-19`)
- [ ] Bookmarks + Categories API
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

- pg18 image stores data in `/var/lib/postgresql/<major>/` — volume must mount `/var/lib/postgresql`, NOT `/var/lib/postgresql/data` (init aborts otherwise).
- SolidStart 2 alpha SSR returns `[object Object]` under Bun runtime → web/admin dev images run vite on real Node; Bun is install-only.
- Changing `bun.lock` requires `docker compose down -v && docker compose up --build` to re-seed the node_modules named volumes.
- Each new `packages/<name>` needs a `COPY packages/<name>/package.json …` line added to BOTH `apps/web/Dockerfile-dev` and `apps/admin/Dockerfile-dev`.
- `bunfig.toml` must NOT set `[install.lockfile] print = "yarn"` (regenerates `yarn.lock`, violates Bun-only rule).
- air writes builds to `apps/api/tmp/`. Go build artifacts (`apps/api/api`, `apps/api/tmp/`) are gitignored — never commit them.
- Docs live-reload: `squidfunk/mkdocs-material:9` ships a broken `serve` watcher. The docs image is built from `python:3.12-alpine` instead (`docs/Dockerfile-dev`); `docs/prd/`/`tasks/` reload via `--watch` since mkdocs won't follow their symlinks.
- k8s api probes hit `/hc` — keep `cmd/api`'s health route named `/hc`.
- **fx graph cycle on shared route prefix**: `chi.Mount` panics if two modules `r.Route("/v1/me", ...)` on the same prefix. Modules sharing a prefix must use flat path mounts (`r.With(mw).Post("/v1/me/change-password", ...)`) instead.
- **sqlc `bool` from boolean expression**: `SELECT x IS NOT NULL AS v` gets inferred as `interface{}` — cast: `SELECT (x IS NOT NULL)::BOOLEAN AS v` to lock the type.
- **`RouteRegistrar` import cycle**: keep the type in a leaf package (`internal/transport/http/router`) — never in `internal/app` (which imports modules). Modules import `router`; app imports `router`; neither depends on the other.
- **River + NATS division of labour**: jobs (atomically enqueued in same `pgx.Tx` as the DB write) → River; pub/sub fan-out + realtime → NATS JetStream + NATS WebSocket. Never the reverse — moving jobs onto NATS forces a transactional-outbox table and an idempotency envelope we don't otherwise need at our scale.
- **Tanzil download**: request all marks (`marks`, `sajdah`, `rub`, `tatweel`), otherwise 2,719 Ayahs differ from the full text. The file footer carries the current year, so checksum the Ayah lines, not the file.
- **Env vars per workspace, never inline in compose**: each `apps/<name>/` owns `.env.dev` / `.env.stg` / `.env.live`. compose `env_file:` references them; postgres shares `apps/api/.env.dev` (DATABASE_URL encodes the same creds). Adding a new env key = edit the three `apps/<workspace>/.env.*` files, not `docker-compose.yml`.
