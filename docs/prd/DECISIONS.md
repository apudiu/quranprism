# Decisions

What the product owner decided, in one place. Every entry was confirmed by the product owner. **It is binding**: a PRD must not contradict it. What is not decided stands in [OPEN-QUESTIONS.md](./OPEN-QUESTIONS.md) and in the PRD it belongs to. An entry that is replaced is edited in place, with the date and the reason, and never deleted.

**D** is product, **A** is architecture, **W** is how we work.

## Product

| # | Date | Decision | Where |
|---|---|---|---|
| D1 | 2026-12-31 | Free for everyone, paid for by donations. A plain-text Sponsors page may exist, but nothing interrupts listening | `funding.md`, `CMP-1` |
| D2 | 2026-12-31 | Guests can listen to everything without an account | `listening.md`, `README.md` |
| D3 | 2026-12-31 | Quick listen comes first; playlists are the second way | `listening.md` |
| D4 | 2026-12-31 | Purity is per Surah and language: one translator, never mixed | `translation.md`, ADR 0002 |
| D5 | 2026-12-31 | A recording belongs to the exact text that was read | `recitation.md`, ADR 0002 |
| D6 | 2026-12-31 | Verses a translator joined are played as one passage | `playback.md` |
| D7 | 2026-12-31 | Only what a recognised institution published or reviewed, from a written allowlist. Any recognised publisher counts, academic ones too; the publisher is shown and the listener decides | `sources.md` |
| D8 | 2026-12-31 | Existing human recordings first. The launch has the languages whose rights are cleared. For the others the owners are asked, and where that fails a human narrator is recorded. A language stays hidden until it has audio | `recitation.md`, `sources.md`, `listening.md` |
| D9 | 2026-12-31 | Women may read translations. The Arabic is recited by men only | `recitation.md` |
| D10 | 2026-12-31 | The Arabic text comes from Tanzil | `content.md`, `CMP-6` |
| D11 | 2026-12-31 | Links can be shared in v1. Comments, profiles and collaboration are v2 | `sharing.md`, `collaboration.md` |
| D12 | 2026-12-31 | An installable web app, no native apps in v1 | `listening.md` |
| D13 | 2026-12-31 | The player stays visible while browsing. Layout and design are our own | `playback.md` |
| D14 | 2026-12-31 | Sleep timer, repeat of a count or a range, and pauses between languages are in v1 | `playback.md` |
| D15 | 2026-12-31 | The interface is in every language that has audio at the launch | `localization.md` |
| D16 | 2026-12-31 | A new account keeps no listening data on the server. A listener can turn on syncing the resume point, or also a history, each with a consent of its own | `privacy.md`, `PRV-19`, `PRV-20` |
| D17 | 2026-12-31 | Letters to rights holders go out after v1 is complete, with a link to a private demo. Until then the assets only serve the demonstration | `sources.md`, `SRC-16` to `SRC-19` |
| D18 | 2026-12-31 | The test of background playback on an iPhone waits until one can be borrowed | `playback.md`, `PB-27` |
| D19 | 2026-12-31 | The publisher confirms in writing that a human read a recording. The narrator is named where known. A recording we commission has a named narrator and a signed statement | `sources.md`, `SRC-6` |
| D20 | 2026-12-31 | The primary listener is a Muslim who does not know Arabic | `README.md` |
| D21 | 2026-12-31 | One developer, and no fixed date. The launch comes when all of v1 is finished | `README.md` |
| D22 | 2026-12-31 | When a translation changes after it was recorded, listeners see the exact text that was read | `translation.md`, ADR 0002 |

## Architecture

| # | Date | Decision | Where |
|---|---|---|---|
| A1 | 2026-12-31 | Web and admin run on Solid 2 and Bun, with one catalog of versions for all of them | ADR 0004 |
| A2 | 2026-12-31 | Huma describes the API. The OpenAPI document comes from the Go types | ADR 0003 |
| A3 | 2026-12-31 | Orval writes the TypeScript client. TypeScript 5.9 is not brought in for a tool | ADR 0003 |
| A4 | 2026-12-31 | For critical parts only renowned packages, or new ones that can clearly be trusted | `AGENTS.md` |
| A5 | 2026-12-31 | Nothing in this repository names the owner's other repositories | `AGENTS.md` |

## How we work

| # | Date | Decision | Where |
|---|---|---|---|
| W1 | 2026-12-31 | How much process a change gets depends on its risk: very simple, normal or big | `docs/REVIEWS.md` |
| W2 | 2026-12-31 | Always a full review: sign-in, permissions and personal data; Quran text, translations and audio; migrations; shared code and donations | `docs/REVIEWS.md` |
| W3 | 2026-12-31 | Small and normal work is committed only when asked. Big work that was handed over as a whole is committed and pushed at once, on its own branch, never on `dev` or `main` | `AGENTS.md`, `docs/BIG-WORK.md` |
| W4 | 2026-12-31 | The folders are `packages/`, `infra/` and `docs/prd/` | `AGENTS.md` |
| W5 | 2026-12-31 | The PRDs keep their short lists of requirements. Decisions and open questions stand in one file each | `docs/prd/README.md` |
| W6 | 2026-12-31 | Nothing is decided or guessed for the product owner. Every question comes with a recommended answer | `AGENTS.md` |
| W7 | 2026-12-31 | At most 3 agents run at the same time, builders and reviewers together | `AGENTS.md`, `docs/BIG-WORK.md` |
| W8 | 2026-12-31 | For the building of v1, open questions are not asked. They are settled from the PRD, then the research, then what is usual in the industry, and each is written down for review. This replaces W6 for that work only | `docs/prd/SETTLED.md` |
| W9 | 2026-12-31 | After every reset of a usage limit, big work goes on by itself, without being asked | `AGENTS.md`, `docs/BIG-WORK.md` |
| W10 | 2026-12-31 | The colours are the green and gold of a Mushaf cover: dark green on cream paper by day, gold on deep green by night. Gold is an accent, never small words on a light page | `docs/DESIGN.md` 1.7, 1.8 |
| W11 | 2026-12-31 | As soon as something is done, everything it needed is removed: worktree, branch, containers, volumes, images, build cache, scratch files. Only what this work made | `AGENTS.md`, `docs/BIG-WORK.md` |
| W12 | 2026-12-31 | Tests, builds and all other work of agents always run at the lowest priority for processor and disk. While the owner uses the computer they also keep to its slow cores, containers of tests included. They are slowed down, not stopped, unless the owner says so | `AGENTS.md`, `docs/BIG-WORK.md` |
