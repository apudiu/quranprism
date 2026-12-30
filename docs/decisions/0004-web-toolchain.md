# ADR-0004: Solid 2 on Bun, one catalog, and how each app is rendered

Date: 2026-12-31
Status: accepted

## Context

There are two apps. Listeners use one on slow phones, find it through search engines, and leave it playing for hours. A few people use the other to look after content. One developer keeps both, on several machines, so
there should be one of everything: one runtime, one version of each package, one linter.

## Options considered

### Framework

Solid was the choice since the first commit. This is why it stays, and which version.

| Option | Outcome |
|---|---|
| React with Next.js | Eliminated. The largest choice of parts, but more script on each page, and components run again on every change. A player that marks verses in time wants the opposite. |
| Svelte 5 with SvelteKit | Would do as well. Eliminated because the components we build on (Kobalte) are made for Solid. |
| Solid 1 with SolidStart | Eliminated. Would have to be moved to 2 within the year. |
| **Solid 2** with `@solidjs/vite-plugin`, Solid Router 2 | **Chosen.** Changes only what changed, small, and pages come from the server without a second framework. |

### Runtime and package manager

| Option | Outcome |
|---|---|
| Node with pnpm | Eliminated. Two tools for what one does. |
| **Bun for all of it** | **Chosen.** Installs, runs scripts, tests and the servers. No Node in any image. |

### How pages are rendered

| | Listeners (`apps/web`) | Staff (`apps/admin`) |
|---|---|---|
| Who sees it | everybody, also search engines and link previews | signed-in staff |
| **Chosen** | **on the server, whole pages** | **files; everything in the browser** |
| Why | The first page shows without waiting for script, and one copy serves all | Nothing to find or to cache, and no server that could mix up two people |

Not streamed, because a stream has sent its status before a page can say that its data did not come.

### Checks

| Option | Outcome |
|---|---|
| ESLint with typescript-eslint, Prettier | Eliminated. Slower, and the rules that know types need the older TypeScript. |
| Biome | Eliminated. The rules for Solid 2 and our own are written for the interface of ESLint, which oxlint runs and Biome does not. |
| **oxlint (with types) and oxfmt** | **Chosen.** Fast enough to run on every save, takes Solid's rules and our own. |

## Decision

- **One catalog.** Each outside package has one exact version, in `workspaces.catalog` of the root `package.json`. A workspace says `catalog:`. `tools/check-catalog.ts` runs with the linter.
- **TypeScript 7 for everything**, and no second version for a tool ([ADR 0003](0003-api-contract.md)).
- **One lint configuration**, `packages/ui/lint`. An app adds only its exceptions, each with a reason. A finding is an error or the rule is off.
- **Pages of `apps/web` do not know who asks.** What belongs to a person is loaded in the browser, so a cache in front can never show one person's page to another.
- **`apps/admin` is a folder of files** behind a small server that adds the security headers.
- Vitest tests components and the code of the apps.

## Consequences

- Solid 2 is new, and solid-query for it is a release candidate. We pin exact versions, move the Solid packages together, and write traps down (`memory/solid-2-pitfalls.md`). Examples on the web are mostly for Solid 1.
- Images are Debian slim and not Alpine: the compiler of Solid has no build for it.
- `apps/web` needs a process in production, not only a place for files.
- oxlint calls its plugins alpha. The rules have tests that run oxlint itself, so an update that breaks one fails there.
- The choice of parts for Solid is smaller. Where nothing renowned exists, we build it, behind `packages/ui`.

## References

- `package.json`, `tools/check-catalog.ts`, `packages/ui/lint`, `infra/docker/web.Dockerfile`, `memory/bun-traps.md`
