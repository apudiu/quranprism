# Production image of web or admin: a server that Bun runs.
#   docker build -f infra/docker/web.Dockerfile --build-arg APP=web .
# Keep in step with .bun-version. Not Alpine: see bun-dev.Dockerfile.
FROM oven/bun:1.5.0-slim AS build

WORKDIR /app

COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/
COPY apps/admin/package.json ./apps/admin/
COPY packages/api-client/package.json ./packages/api-client/
COPY packages/app/package.json ./packages/app/
COPY packages/player/package.json ./packages/player/
COPY packages/start/package.json ./packages/start/
COPY packages/ui/package.json ./packages/ui/
RUN bun install --frozen-lockfile

COPY packages ./packages
COPY apps ./apps

ARG APP=web
# Where the browser finds the API. Empty: on the address of the pages, under /v1.
ARG VITE_API_BASE_URL=
# Where the web app for listeners is. The admin app does not build without it.
ARG VITE_WEB_URL=
RUN VITE_API_BASE_URL="${VITE_API_BASE_URL}" VITE_WEB_URL="${VITE_WEB_URL}" sh -c 'bun run generate && bun run --filter "@qp/${APP}" build'

FROM oven/bun:1.5.0-slim

ARG APP=web
ENV NODE_ENV=production PORT=3000
WORKDIR /app
# The build puts every dependency into dist/, so nothing is installed here.
COPY --from=build /app/apps/${APP}/dist ./dist

USER bun
EXPOSE 3000
CMD ["bun", "--bun", "dist/server/start.js"]
