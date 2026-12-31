# apps/api: rules for the Go module

Module `github.com/apudiu/quranprism/api`, one binary `qp` (Cobra). ADR 0001 (fx), 0003 (Huma, errors).

## Layout

- `cmd/qp` · one command each, listed in `commands.go`: `serve:api|worker|cron`, `migrate:*`, `seed:run`, `content:ingest`, `storage:setup`, `source:purge`, `admin:grant`, `user:export|erase`, `openapi`.
- `internal/platform/*` · config, logger, db, cache (Redis), jwt, secret (tokens), mailer, queue (River), pubsub (NATS), storage (S3), media (ffmpeg).
- `internal/transport/http/*` · `middleware` (Guard, limits, CORS), `httperr`, `pagination`, `public`, `router`.
- `internal/modules/<name>/` · `module.go` (fx), `handler.go` (operations), `dto.go` (bodies), `service.go` (rules), `errors.go`.
- `internal/db/queries/*.sql` is written by hand, `internal/db/sqlc` by `make sqlc`. `migrations/` belongs to goose.
- `internal/app` puts it together, `internal/apptest` runs it for tests.

## A request

chi middleware → the operation's Guard → Huma checks the input → handler → service (the rules) → SQL.

- **Every operation goes through a `Guard`**: `SignedIn` (token only, for reading), `Active` (not disabled; the least for all that writes), `Verified` (also a confirmed address; for all that saves or shares), `Permission("group:view")`. `Limited` (per address) goes around the others. A public operation is listed by name in `internal/app/openapi_test.go`; a public **read** also embeds `public.Query`, answers with `public.Of` (ETag, 304, caching) and has its path in `publicPaths` (`middleware/public.go`).
- The Guard does not know whose a row is: put `user_id` into the `WHERE`, and answer 404.
- A permission is `resource:action`, listed in `acl/catalog.go` with its operation. Never check the name of a group.
- **Every change by staff writes the audit log** in its transaction: `audit.RecordTx`, with `audit.ActorFrom(ctx)` (`ADM-12`).

## Huma

- Operation ids are verbs in kebab-case (`list-groups`) and become the names of the client's functions.
- **A schema has the name of its Go type, without the package.** Two alike stop the program at start.
- Huma sees embedded structs only when their type is exported (`IDInput`, `pagination.Query`). Pointers mean "may be absent".
- Unknown fields and a NUL in any text are refused.
- Constructors do nothing (`qp openapi` has no database): work belongs into fx hooks.
- After a change of the API: `make openapi`, commit `openapi.json`.

## Errors

Every error body is a problem with a stable `code`. Return `httperr.New`, `Invalid` or `InvalidAs` (422 for one field) as sentinels of the module; `E.Details` names several places at once. Anything else is a 500 whose cause is only in the log.

## SQL

- sqlc for every query, in the file of the table's module. Raw pgx only in `platform/db`.
- A list that grows at its beginning uses `pagination.CursorQuery` and `Cut`, one for staff `pagination.Query`.
- Several statements that belong together: `db.InTx`, with a `db.Tx` (the queries, and `tx.Pgx` for River) or only the `*sqlc.Queries`; other modules take part through a method that gets them.
- "Read, decide, write" needs a lock or one statement that does it all. People are locked before any other row: `memory/order-of-locks-on-a-user.md`.
- What must happen even if the caller has gone away runs on `context.WithoutCancel` (`memory/request-context-ends-on-half-close.md`).
- Names and casts of parameters: `memory/sqlc-conventions.md`. `TIMESTAMPTZ` always, explicit `ON DELETE`.

## Personal data

Read `memory/personal-data.md` before you keep anything about people or show them. Store as little as `PRV-15` allows, never an IP address beside a user (`PRV-16`), tokens only as hashes. The logger removes secrets by the name of the attribute (`PRV-10`): log `"token", x`, never a text that contains it. Whoever keeps something is a `personal.Keeper`. Others see people through `present_people`, never `users`. A foreign key to `users` is `CASCADE`, or `SET NULL` where the row stays. A constraint that fails logs the values: ask first, or `ON CONFLICT DO NOTHING`.

## Jobs and messages

**River is for work that must happen**: enqueue it with `InsertTx` in the transaction that causes it. A job may run twice, so it checks first, its arguments hold ids. Workers and periodic jobs (`queue.Daily`) go to the fx group `jobs` as `queue.Jobs`. A job ends after 9 minutes unless its worker has a `Timeout()`; after a kill it runs again after 10. **NATS tells others now**: what is lost there must be found again by reading. `mailer.Outbox` may lose a mail: only for what people can ask for again.

## Telling people

`notify.Service.Send(ctx, tx, Event)` in the transaction that causes it: inbox and email. A new type is one entry in `notify/types.go`. It holds the inbox of the recipient until the commit: whoever tells many does it in short transactions, one for each or a few in the order of their ids, never inside a long job. Words of mails are in `words.go`, in all languages, and go through `mailer.Letter`, names through `mailer.Name`. More: `memory/sending-mail.md`.

## Files and audio

Read `memory/files-and-audio.md` before any work with a file.

- `storage.Receive` takes a stream to the disk, `Put` stores it whole or not at all. **A key is written once**: other content is `ErrExists`. Close what `Receive` and `Fetch` return.
- `ErrUnreachable` means later: a job runs again, an operation answers 503.
- The API has keys that cannot delete from `private` nor write to `public`: such work is a job. Never log a signed address.
- An operation that takes a file: `g.Uploads(g.Permission("…", op))`.
- `media.Measure` works only in the worker, in a job with a `Timeout()` of its own. A `*media.Refusal` is final and for staff; every other error is ours, so the job runs again.
- Tests: `storagetest.Env(t)` before `apptest.Start`; files come from `mediatest.Tone`, never from a recording.

## The Arabic text

`content` owns it. Never touch `content/data`, and type no Arabic. `ayahs` and `surahs` refuse changes by trigger (`refuse_change()`). Arabic goes out through `content.Service` only; while its check of the text fails, that is a 503.

## The catalog

Read `memory/catalog-rules.md` before you show, store or play what has a Source, or add a table that belongs to one. Whether a use is allowed is decided by `permissions_for` and `use_covered` in SQL, and nowhere else.

## A new module

1. Migration (`YYYYMMDDHHMMSS_what.sql`, with Down), queries, `make sqlc`.
2. `internal/modules/<name>` as in `audit` (small) or `auth`. `module.go` puts the handler into the group `routes`.
3. One line in `Domains` in `internal/app/module.go`.
4. Tests, `make openapi`.

A module uses another one's `Service`, never its queries.

## Tests

Table-driven, doubles by hand. Against the real thing: `//go:build integration` and `apptest.Start(t)`. Test twice, at once, and with somebody else's data. Break the rule once. `make test-api`, `test-integration`, `lint-api`.
