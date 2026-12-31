# quranprism

A free Quran listening service in many languages: the Arabic verse, then the translations a listener picks, read by people, verse by verse. No ads.

## Start

You need Docker, [Go](https://go.dev/dl/) and [Bun](https://bun.sh) in the versions of `apps/api/go.mod` and `.bun-version`, and `make`.

```
bun install
make up
```

`make up` builds and starts everything in Docker and migrates the database. The first time takes some minutes.

| What | Address |
|---|---|
| Web app for listeners | http://localhost:3002 |
| Admin app | http://localhost:3001 |
| API, with its description | http://localhost:3000/docs |
| Mails that were sent | http://localhost:8025 |

Is a port taken, or do you have a second clone? Copy `.env.example` to `.env` and give this one its own ports and name.

**The first administrator:** sign up in the web app (until it has that page: `POST /v1/auth/signup` at the API's `/docs`), confirm the address with the mail at port 8025, then `make seed` and `make grant EMAIL=you@example.com`.

`make` alone lists every command. More, also about production: [docs/RUNNING.md](docs/RUNNING.md).

## Where things are

| Folder | What |
|---|---|
| `apps/api` | the API, worker and scheduler: one Go program, `qp` |
| `apps/web`, `apps/admin` | the app for listeners, and the one for staff |
| `packages` | TypeScript that both share: components, API client |
| `docs/prd` | what the product does and why |
| `docs` | how it is built and run, and the decisions |
| `tasks`, `memory` | the state of the work, and what was learned |

Rules for working on it: [AGENTS.md](AGENTS.md).
