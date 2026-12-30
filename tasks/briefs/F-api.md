# F-api · Tooling, documents and the state of the API

Worktree `wt-api`, branch `work/t-004-api`. Yours: `apps/api`, `infra`, `Makefile`, `docker-compose.yml`, `tools` (not `tools/big-work` and `tools/claude-hooks`),
`.github`, `renovate.json`, `README.md`, `MEMORY.md`, `memory/`, `docs/RUNNING.md`, `docs/architecture.md`, `docs/database-schema.md`, `docs/decisions/`,
`apps/api/AGENTS.md`. Not yours: the web apps and `packages/`, `docs/prd`, `docs/DESIGN.md`.

The way of working was taken over from the owner's newer repository (path in your prompt, read only, for you alone). Slices, in this order:

1. **The API as it is, proven.** `go test -race ./...`, the integration tests (`-tags integration`), `sqlc diff` (v1.32.0), golangci-lint v2.16.0, `make check` for
   the Go part. Then the stack in Docker on ports of your own through `.env`: `make up`, `migrate`, `seed`, `grant`, `down`; the production images
   build and start (`infra/docker/api.Dockerfile`; the web image is checked later). Put right what does not work.
2. **Sign-in as the PRD asks** (`docs/prd/accounts.md`, `docs/prd/privacy.md`, with what `docs/prd/SETTLED.md` says). Compare each requirement with the
   code and build what is missing: 72 bytes as the longest password with a clear message (S1), refresh rotation in one transaction with
   reuse of an old token ending the family (with a short time in which a lost answer may be repeated), lockout (`ACC-9`), disabled accounts (`ACC-7`), email change with both
   confirmations (`ACC-10`), profile fields with UI language (`ACC-6`), acceptance of terms and age at sign-up with version and time (`PRV-18`, S13), sign-out
   everywhere. `GET /v1/me` tells the caller's permissions, so that the admin app can build its menu, and there is a route to read the
   audit log (`ADM-13`). Migrations are new files; an applied one is never edited. Deletion and export of personal data come later, with the modules that hold it.
3. **`apps/api/AGENTS.md`** new (at most 6,000 characters): the layout as it is, the way of a request, Huma and how schemas are named, `Guard` and permissions, problem
   bodies and codes, pages of a list, sqlc rules, jobs (River) against fan-out (NATS), fx, tests, how to add a module and a route.
4. **The memory**: `MEMORY.md` (the map, grouped, one line per file that says when to open it) and `memory/*.md`, one fact per file, from the source's
   format. Take over the facts about libraries that we use too, reworded, and the still true "Notes / Gotchas" of `tasks/progress.md`, which become files here. The coordinator
   prunes `tasks/progress.md`.
5. **Documents**: `docs/RUNNING.md`, `README.md`, `docs/architecture.md`, `docs/database-schema.md` as fits, ADR 0003 (Huma, problem bodies, Orval, with what was weighed
   and that TypeScript 5.9 is not brought in for a tool), ADR 0004 (Solid 2, Bun, one catalog, TypeScript 7, oxlint; public web rendered on the server, admin as files).
   `.github/workflows/ci.yml` (what `make check` and the integration tests do, checksums or pinned versions for actions) and `renovate.json`.

Done when `make check` passes for the Go part and the stack runs. After slice 2 send the coordinator a message with the commit (the
description of the API changed: `make openapi`), then go on.
