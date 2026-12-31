# apps/api: rules for the Go module

Module path `github.com/apudiu/quranprism/api`, one binary `qp` (`cmd/qp`, Cobra). How to run it: `docs/RUNNING.md`. Why it is built so: ADR 0001 (fx), 0003 (Huma, errors, client).

## Layout

- `cmd/qp` · one command per process or job: `serve:api|worker|cron`, `migrate:*`, `seed:run`, `content:ingest`, `storage:setup`, `admin:grant`, `openapi`. No business rules.
- `internal/platform/*` · config, logger, db, cache (Redis), jwt, mailer, queue (River), pubsub (NATS), storage (S3), media (ffmpeg). Knows no module; depguard checks it.
- `internal/transport/http/*` · `middleware` (Guard, limits, CORS), `httperr`, `pagination`, `public`, `router`.
- `internal/modules/<name>/` · `module.go` (fx), `handler.go` (operations), `dto.go` (bodies), `service.go` (rules), `errors.go`.
- `internal/db/queries/*.sql` is written by hand, `internal/db/sqlc` by `make sqlc`. `migrations/` belongs to goose.
- `internal/app` puts it together. `internal/apptest` runs it for integration tests.

## A request

chi middleware (request id, client, log, recover, CORS) → Huma reads and checks the input → the operation's Guard → handler → service → SQL. The handler only translates; rules are in the service.

- **Every operation goes through a `Guard`**: `SignedIn` (token only, for reading), `Active` (not disabled; the least for every operation that writes, a test checks it), `Verified` (also a confirmed address; for all that saves or shares), `Permission("group:view")`. `Limited` adds a limit per address and goes around the others. A public operation is listed by name in `internal/app/openapi_test.go`; a public **read** also embeds `public.Query`, answers with `public.Of` (ETag, 304, caching) and has its path in `publicPaths` (`middleware/public.go`).
- Whether a row belongs to the caller is not the Guard's business: put `user_id` into the `WHERE`, and answer 404.
- A permission is `resource:action`, listed in `acl/catalog.go` together with the operation that asks for it. Never check the name of a group.
- **Every change by staff writes the audit log** in the same transaction: `audit.RecordTx`, with `audit.ActorFrom(ctx)` (`ADM-12`).

## Huma

- Operation ids are verbs in kebab-case (`list-groups`) and become the names of the client's functions.
- **A schema has the name of its Go type, without the package.** Two modules with a `Request` stop the program at start: `CreateGroupRequest`, `AuditEntry`.
- Huma sees embedded structs only when their type is exported (`IDInput`, `pagination.Query`). Pointers mean "may be absent".
- Unknown fields are refused, and so is a NUL in any text (`middleware.NoNUL`). Put into tags what a client can check itself, and into the service what needs a message or a code of its own.
- Constructors must not do anything: `qp openapi` builds the graph without a database. Work belongs into fx hooks.
- After a change of the API: `make openapi`, and commit `packages/api-client/openapi.json`.

## Errors

Every error body is a problem with a stable `code`; `detail` may be reworded. Return `httperr.New`, `Invalid` or `InvalidAs` (422 for one field) as sentinels of the module. Anything else becomes a 500 whose cause is only in the log. A 429 comes from `TooManyRequests`, which sends `Retry-After`. Behind the Guard a 401 only says that the session is over: the client then refreshes and asks again. (`invalid_credentials` at sign-in is the one other 401.)

## SQL

- sqlc for every query, in the file of the table's module. Raw pgx only in `platform/db`.
- Several statements that belong together: `db.InTx`, with a `db.Tx` (the queries, and `tx.Pgx` for River) or only the `*sqlc.Queries`. The service of another module takes part through a method that gets the `*sqlc.Queries` (`users.CreateTx`).
- "Read, decide, write" needs a lock or one statement that does it all. Whoever changes somebody's sessions or password holds `LockUser` first, before any other row.
- What must be counted or ended even if the caller has gone away runs on `context.WithoutCancel` (`memory/request-context-ends-on-half-close.md`).
- Name parameters that appear twice (`sqlc.arg`), and cast what sqlc cannot infer (`memory/sqlc-conventions.md`).
- `TIMESTAMPTZ` always, explicit `ON DELETE`. Never edit an applied migration. No schema change when a program starts.

## Personal data

Store as little as `PRV-15` allows, and never an IP address beside a user (`PRV-16`). Tokens are kept as hashes. The logger removes secrets by the name of the attribute (`PRV-10`): log `"token", x`, never a text that contains it. Email addresses are masked wherever they stand. A new table about a user has `ON DELETE CASCADE` and has to be part of export and deletion (`PRV-2`, `PRV-5`).

## Jobs and messages

**River is for work that must happen**: enqueue it with `InsertTx` in the transaction that causes it. A job may run twice, so it checks first; its arguments hold ids, not content (`auth.send_link` holds an address, because the request must not look it up, and deletes its job). A module gives its workers and periodic jobs to the fx group `jobs` as `queue.Jobs` (see `content/module.go`); every started process gets them all. Something for each day is `queue.Daily`. A job ends after 9 minutes unless its worker has a `Timeout()`; one whose worker was killed runs again after 10. **NATS is for telling others now** (fan-out, browsers): what is lost there must be found again by reading. Never the other way round. `mailer.Outbox` sends after the answer and may lose a mail: only for what people can ask for again, and never where the answer must not tell whether an address is known.

## Files and audio

- `storage.Receive` takes a stream to the disk, with a limit, and gives size and SHA-256; `Put` stores it whole or not at all. **A key is written once**: the same content again is no error, other content is `ErrExists`. A file has one key in both buckets, `Copy` brings it from one to the other. Close what `Receive` and `Fetch` return: that removes it from the disk.
- `ErrUnreachable` means later, not never: a job fails and runs again, an operation answers 503. A missing bucket or right is neither that nor `ErrNotFound`.
- The API has keys that cannot delete from `private` nor write to `public`: such work is a job. A signed address is as good as the file: never log it.
- `media.Measure` works only in the worker. A `*media.Refusal` is final, and its code is for staff; every other error is ours, so the job runs again. The limits of the PRD (size, bit rate, what is unusual) are for the module that asks.
- Tests: `storagetest.Env(t)` before `apptest.Start`, or `storagetest.Open`; files come from `mediatest.Tone`, never from a recording.

## The Arabic text

`content` owns it. The files in `content/data` are byte for byte those of Tanzil: never edit, format, normalise or replace them, and type no Arabic in code or tests, take it from there. `ayahs` and `surahs` refuse changes by trigger (`refuse_change()`, use it for other insert-only tables). Take Arabic that goes out from `content.Service`: it compares each answer with the pinned text. While a check fails or could not run, all of it answers 503 `content_check_failed` and the rest works.

## A new module

1. Migration (`YYYYMMDDHHMMSS_what.sql`, with Down), queries, `make sqlc`.
2. `internal/modules/<name>` as in `audit` (small) or `auth`. `module.go` provides the handler in the group `routes`.
3. One line in `Domains` in `internal/app/module.go`. The handler gives its operations full paths under `/v1`.
4. Tests, `make openapi`.

A module may use another one's `Service`, never its queries' results as its API. fx reports a cycle at start; break it with a small interface where it is needed (`middleware.AccountChecker`).

## Tests

Table-driven, doubles by hand. Against the real thing with `//go:build integration` and `apptest.Start(t)`: `SignUp`, `Grant`, `Send`, `Refused`, `Mail.Token`. Test what happens twice and at once, and with somebody else's data. Break the rule once and see that the test notices. `make test-api`, `make test-integration`, `make lint-api`.
