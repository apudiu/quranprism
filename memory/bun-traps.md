---
name: bun-traps
description: Bun quietly runs Node, or a folder in place of a program; no Alpine; no yarn.lock
metadata:
  type: project
---

- **`bun run vite` runs Node** where Node is installed, because of the first line of vite's script. Scripts say `bun --bun`.
- **`bun --bun NAME` runs a folder `./NAME` before the program `NAME`.** With a folder `eslint/` beside `package.json`, `bun --bun eslint .` runs the
  folder, says nothing and answers 0. Never name a folder there after a tool.
- **No Alpine image** for anything that builds the web apps: `@solidjs/compiler` has no build for musl. `oven/bun:<version>-slim`.
- **`bunfig.toml` never gets `print = "yarn"`** under `[install.lockfile]`: it writes a `yarn.lock` with each install, and only `bun.lock` is ours.
- Bun stands in `.bun-version`, `package.json`, two Dockerfiles and the CI. They change together.
