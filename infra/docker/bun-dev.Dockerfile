# Development image for web and admin, and for generating the API client. One image
# for all: they differ only by their folder and port.
#
# There is no Node here: Bun installs, runs vite and renders the pages, in
# development as in production.
#
# Debian slim, not Alpine: @solidjs/compiler publishes no musl build, and the wasm it
# falls back to does not run under Bun. Keep in step with .bun-version.
FROM oven/bun:1.5.0-slim

WORKDIR /app

# Manifests and lockfile first, so that the install is reused until a dependency
# changes. Every workspace needs its line here and its volume in docker-compose.yml;
# tools/check-catalog.ts sees to it.
COPY package.json bun.lock bunfig.toml ./
COPY apps/web/package.json ./apps/web/
COPY apps/admin/package.json ./apps/admin/
COPY packages/api-client/package.json ./packages/api-client/
COPY packages/app/package.json ./packages/app/
COPY packages/player/package.json ./packages/player/
COPY packages/start/package.json ./packages/start/
COPY packages/ui/package.json ./packages/ui/

RUN bun install --frozen-lockfile

ARG APP=web
WORKDIR /app/apps/${APP}

# --bun, because the first line of vite asks for Node.
CMD ["sh", "-c", "exec bun --bun node_modules/.bin/vite --host 0.0.0.0 --port ${PORT}"]
