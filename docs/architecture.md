# Architecture

How the parts fit together. Why they were chosen: [decisions](decisions/0001-di-fx-modular-monolith.md). How to write code in them: `apps/api/AGENTS.md`, `apps/web/AGENTS.md`.

```
            Cloudflare
        ┌───────┼────────────┐
        ▼       ▼            ▼
   web (Bun)  admin (Bun)  qp serve:api ──► PostgreSQL   data, jobs, audit log
   pages from  files        │        │ ───► Redis        limits
   the server               │        └────► NATS         news to other instances and browsers
                            ▼
              qp serve:worker, qp serve:cron ──► mail, later audio
```

## The parts

| Part | What it does | Scales by |
|---|---|---|
| `apps/web` | Pages for listeners. Public ones are drawn on the server without knowing who asks, so one copy serves everybody. What belongs to a person comes in the browser | more instances, and the cache in front |
| `apps/admin` | The app for staff. Files, with all data in the browser | not needed |
| `qp serve:api` | The only way to the data. Keeps no state of its own | more instances |
| `qp serve:worker` | Jobs from the queue. **Has to run**: links for a new password, and the confirmation when it is asked for again, are sent by it; so is the daily check of the Arabic text | more instances |
| `qp serve:cron` | Puts recurring jobs into the queue, also while no worker is up. Workers can do it too: River elects one process | one instance |
| PostgreSQL | The truth. Jobs are rows in it, written with the change that causes them | |
| Redis | Limits on requests. Its loss costs counters, nothing else | |
| NATS | Tells other instances and browsers that something changed. May lose a message; who missed it reads again. **Connected, not used yet** | |

`qp` is one program with a command for each process, so that no two of them come from different commits.

## Inside the API

Modules (`internal/modules`) on top of the platform (`internal/platform`), put together by fx (`internal/app`). A module owns its tables, routes and errors. The platform knows no module; the linter checks it.

| Module | What it owns |
|---|---|
| `auth` | sign-up, sign-in, sessions, passwords, lockout, change of address |
| `user` | the account and profile, `/v1/me`, what somebody agreed to |
| `acl` | permissions, groups, members, disabling accounts |
| `audit` | the log of what staff did |
| `content` | Surahs, Ayahs, Juz, sajdah marks |

## The Arabic text

The files of Tanzil are part of the program. `qp content:ingest` copies them into the database after the migrations, and refuses if an Ayah is there that differs. The API checks the tables when it starts, before it listens, and a job checks them daily: the lines are put together again and have to give the pinned checksum (ADR 0002), and every row of the module has to be as the files say, with none too many. Between the checks, each answer is compared with the pinned text before it goes out.

If anything is wrong, or a check cannot run, nothing of the text is served, an error is logged and the audit log gets a row. The rest of the API works. The next check that passes opens the text again. When none has passed for 36 hours, the API says so in the log and in the audit log.

## Signing in

- The **access token** (JWT, 15 minutes) lives in the memory of the page. It is checked without asking the database, except where something is saved, shared or administered.
- The **refresh token** is a cookie that scripts cannot read, for `/v1/auth` only. Each use replaces it. All tokens of one sign-in are a family.
- An old refresh token that comes back within 30 seconds is answered: two tabs asked at once, or an answer was lost. Later it counts as stolen, and the family ends.
- Whoever changes the sessions of a user locks the row of the user first, so that "sign out everywhere" misses none.
- Ten wrong passwords in a row close an address for 15 minutes, whether it has an account or not.

## Trust

- The API checks every permission itself. What the admin app hides is only a convenience.
- Asking for a new password, or for the confirmation again, never tells whether an address has an account, neither by the answer nor by its time: the request only queues a job, and the worker looks. That job is deleted when it is done, because it holds the address. Signing in tells nothing either. Signing up and changing the address do say that an address is taken (S29).
- A mailbox gets at most five links an hour of each kind. That is counted for unknown addresses too.
- Whoever is disabled can change nothing from the next request on. Reading works until the access token ends.
- No IP address is stored with a user (`PRV-16`). Limits per address live in Redis and are gone after their time.
- Logs hold no passwords, tokens or cookies, and of email addresses only the domain (`PRV-10`).
- The database itself refuses to change or delete a line of the audit log (`ADM-12`).
