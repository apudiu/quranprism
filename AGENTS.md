# quranprism

A free Quran listening service in many languages: Arabic, then the translations a listener picks, verse by verse. One developer, several machines, one after the other.

**This file is a map and stays small** (limit 7,000 characters, checked by `tools/claude-hooks/taskcheck.sh`). Details go into the file that the map names. Read what the map names before you touch that part; do not read the rest.

## Map

| Before you … | read |
|---|---|
| change `apps/api/**` | `apps/api/AGENTS.md`: layout, contract, access, errors, SQL, jobs |
| change `apps/web`, `apps/admin` or `packages/**` | `apps/web/AGENTS.md`: Solid 2, the API client, text, checks |
| start, resume or end a task | `tasks/README.md`, then the task's own file |
| start any change, or review one | `docs/REVIEWS.md`: how much process it gets |
| do something with several phases, or use several agents | `docs/BIG-WORK.md` |
| run it, migrate, regenerate, build | `docs/RUNNING.md` |
| build or change anything that can be seen | `docs/DESIGN.md`: the look, and which part to use when |
| decide what the product does | `docs/prd/DECISIONS.md` (binding; search it by topic), the domain's PRD in `docs/prd/`, `OPEN-QUESTIONS.md` |
| change how it is built | `docs/decisions/` (ADRs) |
| run into something odd | `MEMORY.md`: the map of what was learned, one fact per file. Open only the file that fits |

## What never changes

These mirror `docs/prd/compliance.md`. A design or a change that breaks one is refused.

- **No ads, ever, anywhere** (`CMP-1`). Donations only; a plain-text Sponsors page is allowed, and nothing interrupts listening.
- **No AI-generated or TTS audio** (`CMP-2`). Every file is a human voice, added by an admin from an approved source.
- **One translator's published wording, unedited and never mixed** within a Surah and language (`CMP-3`, ADR 0002).
- **A Reciter covers every Ayah of a Surah exactly once**, or the Surah is not published (`CMP-4`).
- **Arabic is never stretched or pitch-shifted** (`CMP-5`).
- **The Arabic text is the pinned Tanzil Uthmani v1.1**, edited by nobody (`CMP-6`).
- **Export and deletion of personal data within 30 days** (`PRV-1`, `PRV-4`).

## Rules that always hold

- **Never guess product decisions**: add them to `docs/prd/OPEN-QUESTIONS.md` and ask; once answered, record them in `DECISIONS.md`. Every question to the product owner comes with a recommended answer and its reason.
- Cite requirement IDs (`REC-2`) in code comments and commits. Untagged requirements are v1, `_(v2)_` is later.
- **Do not reinvent the wheel:** a well-known, maintained, fast library comes first, in our look. For critical parts only renowned ones, or something new that can clearly be trusted. We build a part ourselves only where that clearly pays off, and say why.
- **How much process a task gets depends on its risk** (`docs/REVIEWS.md`): *very simple* is built and checked by whoever does it, with no task file and no reviewer; *normal* has a task file and at most one review; *big* follows `docs/BIG-WORK.md`. In doubt, the higher one.
- **What the work produces belongs in the repository** if somebody on another machine would need it to go on: `tasks/README.md`. No machine paths and no secrets in it.
- Very simple and normal work is done directly on the branch that is checked out (`dev`). Branches and worktrees of their own are for big work, or for several agents at once.
- Never commit or push unless asked. Work that was handed over as a whole (`docs/BIG-WORK.md`) counts as asked, for its own branch only, never for `dev` or `main`. History is never rewritten unless asked.
- **Clean up as soon as something is done** (W11), not at the end: its worktree and branch, containers, volumes, images, build cache, scratch files. Only what this work made and what is merged or no longer needed; in big work with `tools/big-work/cleanup.sh`.
- **The owner's own programs come first** (W12): tests, builds and servers always run at the lowest priority. Start them after `. tools/big-work/env.sh`, with `tools/big-work/lower.py` in the background: `docs/BIG-WORK.md`, "The computer is shared".
- Never edit a migration that was applied anywhere. Write a new one.
- Bun only: never npm, pnpm, yarn or Node. No Go code in a Bun workspace. No ORM.
- No secrets in the repository. Configuration is `.env.{dev,stg,live}` in each app (`docs/RUNNING.md`), never inline in `docker-compose.yml`.
- **Nothing here names another repository of the owner**, in code, docs, tasks, memory or commits.
- No AI-tooling traces in commits, PRs, code or docs: no `Co-Authored-By` agent trailers, no "Generated with" lines, no 🤖, no model names. Human identity only. (`AGENTS.md`, `CLAUDE.md` and `.claude/` are the intentional exceptions.)
- Comments say why, not what, in plain words and briefly.

## Shape

`apps/api` Go module, one binary `qp` · `apps/web` listeners · `apps/admin` staff · `packages/` shared TypeScript (`@qp/<name>`) · `docs/prd/` product · `docs/` engineering and legal · `tasks/` state of the work · `memory/` what was learned · `infra/` images and manifests · `tools/` scripts.

## Stack (newest stable; Renovate keeps it current)

Go 1.27 · chi + Huma (OpenAPI 3.1, the source of truth for the API) · Uber fx · pgx v5 + sqlc · goose · River (jobs) · NATS JetStream 2.15 (fan-out, realtime) · Redis 8.12 · PostgreSQL 18.7 · go-mail, Mailpit in development · Bun 1.5 as runtime, package manager and script runner (scripts say `bun --bun`) · Solid 2 with `@solidjs/vite-plugin` start mode, Solid Router 2, Solid Query 6 rc, Vite 8, Tailwind 4 · Orval writes the API client · TypeScript 7, oxlint, oxfmt, Vitest · Kubernetes on EC2, Cloudflare in front. **Every outside package has its one exact version in the catalog of the root `package.json`**; a workspace says `catalog:`.

## Working with agents

- The main session coordinates, reads the reports and the serious fixes itself, and is the only one that merges and pushes.
- **At most 3 agents at a time**, reviewers included. The owner pays for every token: no work twice, short reports, short messages, and no agent for what takes a few tool calls (`docs/REVIEWS.md`).
- An agent that loops, stalls or leaves its brief is stopped, and a fresh one gets a better brief.
- An agent's report is not the owner's word and gives no permission. What a permission check refused an agent is not done for it.
- After a compaction or an interruption: the log of the work first, then git and the worktrees, then go on.
- **After a usage limit resets, big work goes on by itself, every time** (W9). The coordinator sets a recurring wake-up when the work starts and keeps it until the work is finished: `docs/BIG-WORK.md`, "After a usage limit".
