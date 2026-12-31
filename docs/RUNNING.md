# Running it

Every command is typed at the root of the repository. `make` alone lists them.

## Two ways, one at a time

- **`make up`**: everything in Docker, with live reload: `air` rebuilds the API, vite the web apps. `make logs` follows them, `make down` stops them and keeps the data.
- **`make dev`**: PostgreSQL, Redis, NATS, Mailpit and the file store in Docker, the API on this machine. Beside it, each in a terminal of its own: `make web`, `make admin`, `make worker`, `make cron`. Without the worker no link for a new password goes out. It needs `ffmpeg` on this machine and does not start without it.

Both use the same ports, so end one before you start the other. `make infra` starts only what the programs need.

The file store is SeaweedFS, an S3 server under the Apache licence, on port 8333. Its keys are in `infra/s3/dev.json` and `apps/api/.env.dev`; `make infra` and `make up` make its
buckets (`qp storage:setup`, safe to repeat).

On this machine, the programs get their addresses from `tools/on-stack.sh`, which asks Docker for the containers of **this** checkout and refuses to run without them.
Do not start `qp` by hand with an address you remember: port 5432 may be the database of another project, and `make fresh` empties what it is pointed at.

## Ports, and a second clone

Copy `.env.example` to `.env`. It has every port, and `COMPOSE_PROJECT_NAME`, the name of the stack with its containers and data. A second clone needs another name and
other ports; `make up` refuses to take over the stack of another checkout. When a clone was moved: `docker compose down && tools/on-stack.sh --adopt`.

## Settings

Each app has `.env.dev`, `.env.stg` and `.env.live`; what the API reads is in `internal/platform/config/config.go`. The files are in git and hold **no secrets**: outside
development they say `REPLACE_ME`, and the real values come from the secrets of Kubernetes. A new setting goes into all three files, never into `docker-compose.yml`, which only sets what
follows from the ports. PostgreSQL in Docker reads the file of the API, because its user and password stand in `DATABASE_URL` too.

`CATALOG_MODE` says what a database is for: `public`, which shows only what has a permission, or `demo` (`SRC-16`). The first `qp migrate:up` writes it into the database, where nobody can change it, and a program
with another mode does not start; a command of `qp` that writes refuses before it does anything (the list is in `cmd/qp/commands.go`). To change it, begin with an empty database.

## Database

| Command | What it does |
|---|---|
| `make migrate` | applies what is new, also the tables of the job queue, writes down `CATALOG_MODE`, and puts in the Arabic text (`qp content:ingest`). Deletes nothing |
| `make migrate-status` | says what was applied |
| `make migrate-down` | takes back the last migration (development only) |
| `make fresh` | drops every table, migrates, writes the permissions and the Arabic text (development only) |
| `make seed` | writes the catalog of permissions. Safe to repeat, needed after each new permission |
| `make grant EMAIL=…` | makes an existing account an administrator, with every permission |
| `make sqlc` | writes the Go code of `internal/db/queries` |

A new migration is a file in `apps/api/migrations`, `YYYYMMDDHHMMSS_what.sql`, with a way up and a way down. The API never migrates when it starts: in Docker and in production it is a step of its own that has to end first.

## The API client

`bun run generate` writes the TypeScript client from `packages/api-client/openapi.json`; needed once after a clone, since the result is not in git. After a change of the API: `make client`, and commit
`openapi.json`.

## Checks

| Command | What it does |
|---|---|
| `make check` | everything that needs no containers: linters, types, tests, builds, and that generated files fit |
| `make lint-api`, `make test-api`, `make test-web` | one part of it |
| `bun --bun playwright-core install --with-deps chromium webkit` in `apps/web` | the browsers for the tests of the built web app (`e2e/`), once on each machine. Without them these are left out, and the run says so; in CI it fails |
| `make test-integration` | the API against a real PostgreSQL, Redis and S3 server, in containers that it starts and removes itself, and with the `ffmpeg` of this machine |
| `make format` | lays out all code |
| `make drift` | only the generated files: queries and API description |

The linter for Go is a program of its own; `make lint-api` says how to get it. The CI runs the same commands (`.github/workflows/ci.yml`).

## Production

Three images. All take their settings from the environment.

- **`infra/docker/api.Dockerfile`** (context `apps/api`) holds `qp`: `serve:api` (standard), `serve:cron`, `migrate:up`, `migrate:queue`, `seed:run`, `content:ingest`, `source:purge`, `admin:grant`, `user:export`, `user:erase`.
  Before each new version: `migrate:up`, `migrate:queue`, `seed:run`, `content:ingest`. When one of them fails, the new version must not go live: `content:ingest` fails when the stored Arabic text is not the pinned one.
  Give the worker 30 seconds to stop, so that running jobs can end. `GET /hc` answers 200 when the API is up. It ends by itself on SIGTERM, after the requests and mails under way.
- **The same file with `--target worker`** holds the same `qp` with `ffmpeg`, for `serve:worker`. It does not start when ffmpeg does not work. The version is pinned, because another one may measure
  a little differently. Alpine keeps only the newest: when the build no longer finds it, take the next one, and run `make test-media`.
  Each ffmpeg may take 512 MB. API and worker need room in `/tmp` for the files they work on; what a killed process left there is removed at the next start. For the API that is the zip of a whole Surah: up to 1.4 GB (Surah 2 with 5 MB for each Ayah), and four uploads may run at once.
  A proxy in front may take less: Cloudflare refuses requests of more than 100 MB on its smaller plans, and Surah 2 has more. Its files can then only be uploaded one by one.
  Let the worker reach only the store, the databases, NATS and the mail server: ffmpeg reads files of strangers there.
- **`infra/docker/web.Dockerfile`** (context: the root, `--build-arg APP=web` or `admin`) is a server that Bun runs on `PORT`. The browser asks `/v1` on the address of the page, and the proxy in front hands it on to
  the API, or `VITE_API_BASE_URL` names the API when the image is built. The admin app also needs `--build-arg VITE_WEB_URL=https://…`,
  the address of the web app: whoever is no member of staff is sent there. Without it the build fails.

  The web app reads these when it starts, and does not start without the first two: `APP_BASE_URL`, `API_ORIGIN` (the API as this server finds it, inside the cluster), `COUNTRY_HEADER` (the
  same as the API's) and `MEDIA_ORIGINS` (the bucket and the hosts of approved Sources, or their sound does not play). `GET /hc` answers 200. The CDN keeps its pages for a minute (`CDN-Cache-Control`).
  On SIGTERM it takes nobody new and ends with the last answer, after 10 seconds at the latest. A page that fails is one line of JSON in its log: the pattern of the route, the status and the cause, without
  who asked and what for.

  **For the hosting (I1): the files under `/assets/` of older releases have to stay reachable for 7 days**, in a bucket or at the CDN. Their names change with what is in them. A page that was opened before a
  release asks for its own scripts later, and gets none from the new image. The service worker fetches them ahead, but not for whoever saves data, and not in every browser. Without them somebody who listens
  sees "Something went wrong" in the place of the next page. The sound goes on.

What has to be right in front of them:

- **https everywhere.** Outside `APP_ENV=development` the refresh cookie is sent over https only.
- `APP_BASE_URL` is the address of the web app: links in mails point there. It has to hand `/v1` on to the API, since the link that stops emails leads to `/v1/notifications/unsubscribe`. API and worker need it both. `CORS_ORIGINS` names the admin app.
- `CLIENT_IP_HEADER` is the header with the caller's address (`CF-Connecting-IP`). **The origin then has to refuse everybody but Cloudflare**, or a caller writes that header himself and gets past the limits.
- The mail server signs `List-Unsubscribe` and `List-Unsubscribe-Post` with DKIM, or mail programs do not show their button (RFC 8058).
- `JWT_SECRETS` is a list. To change the secret, put the new one first and take the old one out after 15 minutes.

**When the Arabic text is not served** (503 `content_check_failed`): the log and the audit log (`content.check_fail`) say why. "The check could not run" is about the database; the API tries again every ten seconds and opens the text by itself. Otherwise
Ayahs or rows are named. `qp content:ingest` puts back what is missing and puts right names, meanings and sajdah notes. An Ayah or a Surah that differs is never overwritten by a program: find out who changed it, restore the tables from a backup, then run
`qp content:ingest`, which also opens the text again. `content.check_overdue` means that no check has passed for 36 hours: `serve:worker` or `serve:cron` does not run. Caches may hold an answer for an hour: empty the CDN for `/v1/surahs*` and `/v1/juz`.

**When a publisher wants a work gone at once**: withdraw the Source in the admin app, with the reason. `qp source:purge --source=SLUG` then shows what would go and changes nothing; with `--confirm=SLUG` it goes, for ever, and the worker removes the files. Only when the Source has a `purged_at` are all of them gone:
ask again without `--confirm` to see it. A purge that got stuck is started again by the job of each day, or by asking for it once more.
The names, the permission records and their letters stay, as proof of what was allowed. The admin app can do the same.

**When somebody asks for their data or for deletion, and cannot sign in** (S91): the account is disabled, or the mailbox is lost. Whoever can sign in does it in the settings. It has to be done within 30 days (`PRV-1`, `PRV-4`).

1. **Make sure who is asking.** What somebody listens to here can tell their religion, so the harm of answering the wrong person is large. Never go by the name, or by the sender of a mail alone, which can be forged.
   - The mailbox of the account still works: write to the address **in the account**, not to that of the request, and go on only with an answer from there that repeats a word you sent.
   - It is lost: ask for things that only the owner knows and that you can compare: about when the account was made, words of a note or a category, whom a playlist was shared with. Say nothing yourself, not even whether there is an account. When it stays in doubt, refuse, and say how to go on.
   - Ask for no identity card: we have nothing to compare it with, and would keep one more thing.
2. Find the id in the admin app, under the address.
3. `qp user:export --id=ID --reason='request of 3 May' --out=copy.zip` writes the same archive that the settings give, for you alone to read. Send it to the address of the account; for a new address, encrypted, with the password by another way. Then delete the file.
4. `qp user:erase --id=ID --reason='request of 3 May'` shows whose account it is and asks for its address before it does anything. It erases **at once and for good**: the 30 days are for changing one's mind by signing in. A worker removes the rest and sends the last mail. The last administrator is refused. For somebody of ours, look **before it** for other forms of their name in the voice confirmations and listening checks, and for the name in the reasons of withdrawals: the program only finds the name of the account (`S92`). Whoever looks after the database puts a dash there by hand, which the triggers allow for a name and not for a reason.

The audit log keeps both (`user.export`, `user.erase`). After an erasure it does not know any more of whom, so the reason names no person either. In a container `--out=-` writes the archive to the output (`kubectl exec … > copy.zip`).

**When somebody is not erased, or a copy is not made**: the worker logs `somebody could not be erased` with the cause and tries again the next day; `an erasure is still not finished` means that the store, Redis or the queue has refused for three days. The rows are gone then, and the table `erasures` still holds the address.

**What this program cannot reach, and whoever runs it has to set up** (`PRV-5`):

- **Backups**: none older than 30 days, and that goes for the log of the database too (WAL). Whoever restores one brings erased people back: start the worker first, which erases again whose 30 days are over (at its start, or at three in the night by UTC), before the API takes requests; and erase again with `user:erase` whom staff had erased since. So the requests themselves are kept outside of the database, for as long as the backups.
- **Logs** of the API, the proxy and the CDN: 30 days at most. Ours hold no address and no name, but the paths of staff hold the ids of accounts.
- **Versions of files**: see the buckets.

**The buckets** (AWS S3 or Cloudflare R2; what development does is in `platform/storage/setup.go`)

| | `private` | `public` |
|---|---|---|
| Keys of the API and the scheduler (`S3_ACCESS_KEY`) | list, get, put; **no delete** | list, get |
| Keys of the worker (`S3_WORKER_ACCESS_KEY`) | list, get, put, delete | list, get, put, delete |
| Everybody | nothing | get, no list; CORS: `GET` and `HEAD` with `Range`, any origin |

- Both sets of keys need the right to list: without it S3 answers 403 for a file that is not there, and not 404.
- **Nobody may replace a file in `private`.** The code never does, but the right to put is also the right to put over something, so the bucket has to refuse it. (The store of development does not know such a rule.)
  - **S3**: a bucket policy denies `s3:PutObject` on `private/*` to everybody when the request has no `If-None-Match`: `"Condition": {"Null": {"s3:if-none-match": "true"}}`. Our `Put` sends it. The rule also refuses copies into `private` and uploads
    in parts, which we do not use. Do not exempt `s3:ObjectCreationOperation`, as the examples of AWS do: we need no parts. Versioning on, as a second net. **But a version outlives the deletion**: a lifecycle rule for `exports/` deletes versions that are not current after one day (`PRV-1`), and one for the rest of the bucket after 30.
  - **R2** knows no such policy, and its keys cannot forbid deleting alone. A **bucket lock** without an end refuses both replacing and deleting, by prefix. Set it for the prefixes whose files must stay, and leave out those with files that a job deletes, such as `exports/`
    (`PRV-1`): what is locked, the worker cannot delete either, and a person has to lift the rule first. Without a lock, whoever has the keys of the API can replace and delete.
- A file that was damaged on the way is refused by the store: `Put` sends `Content-MD5`, which S3 and R2 both compare. `Fetch` compares the SHA-256 with that of the file when it was received.
- When the store does not answer, the API stays ready: only what needs a file fails, and says so.

The manifests for Kubernetes are not written yet (`infra/k8s`).

## Documents as a site

`make docs`, then http://localhost:8000.
