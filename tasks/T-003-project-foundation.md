# T-003 · Project foundation: workflow, latest versions, Solid 2, typed API client

Status: in progress
Owner/Machine: apu@laptop
Started: 2026-12-31 · Updated: 2026-12-31
Branch: dev · Dashboard: [progress.md](./progress.md)

## Goal

The repository gets firm working rules, a memory, task tracking and tooling. Every dependency is at its newest version from one catalog. Web and admin run Solid 2 on Bun. The API describes itself in OpenAPI and the
apps use a generated client.

**Scope guard:** no product features. The Quran data model and the listening UI are later tasks.

## Context

- Decided by the product owner on 2026-12-31: Orval for the client, Huma for the contract, no TypeScript 5.9, only
  renowned packages for critical parts.

## Plan

- [x] Go modules to the newest versions
- [ ] Huma in front of chi, problem bodies, `qp openapi`, tests
- [ ] One catalog, Bun 1.5.0, TypeScript 7, oxlint, oxfmt, Vitest, `tools/check-catalog.ts`
- [ ] Web and admin on Solid 2, `packages/ui`, `packages/api-client` (Orval)
- [ ] Images: Postgres 18.7, Redis 8.12, NATS 2.15, Mailpit 1.35, Dockerfiles, compose
- [ ] AGENTS.md map, MEMORY.md + `memory/`, `tasks/README.md`, hooks, REVIEWS, RUNNING, CI, Renovate, Makefile
- [ ] ADR 0003 (contract and client), ADR 0004 (frontend)
- [ ] Everything verified: tests, lint, builds, the stack in Docker, both apps in a browser

## Current state → next action

Go modules updated. **Next:** the Huma transport.

## Decisions (task-local)

- fx, River and sqlc stay (ADR 0001).

## Blockers / open questions

- none

## Verification

See `docs/REVIEWS.md`, "Last checks".

## Key files

- `apps/api/internal/transport/http/` · `packages/` · `package.json` · `tools/`
