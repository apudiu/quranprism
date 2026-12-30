---
name: node-modules-in-containers
description: A new package or workspace is missing in the web containers: where their modules live and which lines a new workspace needs
metadata:
  type: project
---

The web containers keep `node_modules` in **anonymous volumes** that lie over the folder of the machine. A container that is made anew keeps the ones it had, so after a
change of `bun.lock` a plain `docker compose up --build` still lacks the new package. `make up` and `make down` remove those containers together with their
volumes. Never `docker compose down -v` for it: that deletes the database too.

**A new workspace `packages/<name>`** needs its line in five places, or the install in the image fails or the container sees the modules of the machine:
`infra/docker/bun-dev.Dockerfile` and `web.Dockerfile` (`COPY` of its `package.json`), and in `docker-compose.yml` the volumes of `gen-client` and of
`web`, and both lists of `init-deps`. `tools/check-catalog.ts`, part of `bun run lint`, says which one is missing.
