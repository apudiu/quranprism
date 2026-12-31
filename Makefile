SHELL := /bin/bash

# The Go module lives in apps/api. The Makefile stays at the root, so that every command is
# typed in one place.
GO := go -C apps/api
QP := $(GO) run ./cmd/qp

# On the host, the addresses come from the containers of this checkout, and nothing runs
# without them: localhost:5432 may be another project's database.
ON_DB := tools/on-stack.sh postgres
ON_S3 := tools/on-stack.sh s3
ON_ALL := tools/on-stack.sh "postgres redis nats mailpit s3"

# Password hashing is slow on purpose, and eight times slower when it is watched for races.
# It shares nothing between goroutines, so that one package is left out.
RACE := -race -gcflags=golang.org/x/crypto/blowfish=-race=false

SQLC_VERSION := v1.32.0
GOLANGCI_VERSION := v2.16.0

# These containers keep node_modules in anonymous volumes. A rebuilt container goes on using
# the ones it had, so a new dependency would be missing, and a container that is removed on
# its own leaves them behind. rm -v takes them with it and touches nothing else.
WEB_CONTAINERS := web admin gen-client

.DEFAULT_GOAL := help

.PHONY: help
help: ## this list
	@grep -hE '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{ printf "  %-18s %s\n", $$1, $$2 }'

## --- run ---

.PHONY: up infra logs down docs dev api worker cron web admin claim

up: claim ## build and start everything in Docker, and migrate
	docker compose rm --stop --force --volumes $(WEB_CONTAINERS)
	docker compose up -d --build
	@at() { docker compose port "$$1" "$$2" | sed -e 's|^0\.0\.0\.0:|localhost:|' -e 's|^\[::\]:|localhost:|' -e 's|^|http://|'; }; \
	echo; \
	echo "  web    $$(at web 3002)"; \
	echo "  admin  $$(at admin 3001)"; \
	echo "  api    $$(at api 3000)/docs"; \
	echo "  mail   $$(at mailpit 8025)"; \
	echo

infra: claim ## start only what the programs need: postgres, redis, nats, mailpit, s3 with its buckets
	docker compose up -d --wait postgres redis nats mailpit s3
	$(ON_S3) $(QP) storage:setup

claim: # refuses when the stack of this name is another checkout's
	@tools/on-stack.sh --claim

logs: ## follow the logs of the programs
	docker compose logs -f api worker cron web admin

down: ## stop everything; the database stays
	docker compose rm --stop --force --volumes $(WEB_CONTAINERS)
	docker compose --profile docs down

docs: ## the documents as a site, with live reload
	docker compose --profile docs up docs

dev: infra migrate ## the rest in Docker, the API on this machine (then: make web, make admin)
	@echo "note: the API runs on this machine now. \`make up\` runs it in Docker; both at once collide on the port."
	$(ON_ALL) $(QP) serve:api

api: ## the API on this machine
	$(ON_ALL) $(QP) serve:api

worker: ## the worker on this machine (needs ffmpeg)
	$(ON_ALL) $(QP) serve:worker

cron: ## the scheduler on this machine
	$(ON_ALL) $(QP) serve:cron

web: ## the web app on this machine
	tools/on-stack.sh "" sh -c 'cd apps/web && exec bun run dev --port "$${WEB_PORT:-3002}"'

admin: ## the admin app on this machine
	tools/on-stack.sh "" sh -c 'cd apps/admin && export VITE_WEB_URL="$${VITE_WEB_URL:-http://localhost:$${WEB_PORT:-3002}}" && exec bun run dev --port "$${ADMIN_PORT:-3001}"'

## --- database ---

.PHONY: migrate migrate-down migrate-status fresh seed grant sqlc

migrate: ## apply the migrations that are new, and put in the Arabic text; deletes nothing
	$(ON_DB) $(QP) migrate:up
	$(ON_DB) $(QP) migrate:queue
	$(ON_DB) $(QP) content:ingest

migrate-down: ## take back the last migration (development only)
	$(ON_DB) $(QP) migrate:down

migrate-status: ## which migrations were applied
	$(ON_DB) $(QP) migrate:status

fresh: ## drop every table and migrate from zero (development only; destroys the data)
	$(ON_DB) $(QP) migrate:fresh
	$(ON_DB) $(QP) migrate:queue
	$(ON_DB) $(QP) seed:run
	$(ON_DB) $(QP) content:ingest

seed: ## write the catalog of permissions into the database
	$(ON_DB) $(QP) seed:run

grant: ## make somebody an administrator: make grant EMAIL=you@example.com
	@test -n "$(EMAIL)" || { echo "usage: make grant EMAIL=you@example.com"; exit 1; }
	$(ON_DB) $(QP) admin:grant --email="$(EMAIL)"

sqlc: ## write the Go code of the queries
	$(GO) run github.com/sqlc-dev/sqlc/cmd/sqlc@$(SQLC_VERSION) generate

## --- API description and client ---

.PHONY: openapi client

openapi: ## write the description of the API to packages/api-client/openapi.json
	@$(QP) openapi > packages/api-client/openapi.json.new && mv packages/api-client/openapi.json.new packages/api-client/openapi.json || { rm -f packages/api-client/openapi.json.new; exit 1; }

client: openapi ## write the TypeScript client from it
	bun run generate

## --- check ---

.PHONY: check lint lint-api lint-web format typecheck test test-api test-web test-integration test-media build tidy drift

check: lint typecheck test build drift ## everything that needs no containers

# A binary release and no `go run` dependency, of the version that CI has. Found on PATH, else
# in GOPATH/bin, where `go install` puts tools and which is often not on PATH.
GOLANGCI ?= $(shell command -v golangci-lint 2>/dev/null || echo $(shell go env GOPATH)/bin/golangci-lint)

lint: lint-api lint-web ## linters, layout of the code, catalog

lint-api:
	@test -x "$(GOLANGCI)" || { echo "golangci-lint not found. Install the version that CI has:"; echo "  curl -fsSL https://raw.githubusercontent.com/golangci/golangci-lint/HEAD/install.sh | sh -s -- -b $$(go env GOPATH)/bin $(GOLANGCI_VERSION)"; exit 1; }
	cd apps/api && "$(GOLANGCI)" run ./...

lint-web:
	bun run lint

format: ## lay out all code
	gofmt -w $$(git -C apps/api ls-files --full-name '*.go' | grep -v /sqlc/)
	bun run format

typecheck: ## types of the web apps and packages
	bun run typecheck

test: test-api test-web ## all tests without containers

test-api:
	$(GO) test $(RACE) ./...
	tools/on-stack-test.sh

test-web:
	bun run test

test-integration: ## tests against a real Postgres, Redis, S3 and ffmpeg (needs Docker and ffmpeg)
	$(GO) test $(RACE) -timeout=15m -tags=integration ./...

# With the very ffmpeg that goes live, and as its user. The tests run inside of the image.
test-media: ## the tests of the audio in the image of the worker (needs Docker)
	docker build -q -t qp-test-media -f infra/docker/api.Dockerfile --target worker apps/api
	CGO_ENABLED=0 $(GO) test -c -tags=integration -o tmp/media.test ./internal/platform/media
	docker run --rm --tmpfs /tmp:exec,mode=1777 -v "$(CURDIR)/apps/api:/src:ro" -w /src/internal/platform/media \
	  --entrypoint /src/tmp/media.test qp-test-media
	docker rmi -f qp-test-media >/dev/null

build: ## production builds of everything, to see that they work (what is deployed are the images)
	$(GO) build -o bin/qp ./cmd/qp
	VITE_WEB_URL="$${VITE_WEB_URL:-https://quranprism.example}" bun run build

drift: ## what is generated has to fit what it is generated from
	$(GO) run github.com/sqlc-dev/sqlc/cmd/sqlc@$(SQLC_VERSION) diff
	$(QP) openapi | cmp - packages/api-client/openapi.json

tidy: ## clean up go.mod
	$(GO) mod tidy
