# For every builder and reviewer of T-004

Read `AGENTS.md`, then your brief, then only what they name. `docs/BIG-WORK.md` and `docs/REVIEWS.md` hold the way we work.

- **Your worktree is your place.** The main checkout belongs to the coordinator: read there, never write. Commit on your
  branch in small steps with plain messages (what and why, requirement IDs). Never push, never merge, never touch `dev`, `main` or `work/v1`.
- No traces of tools in commits, code or documents: no trailer, no model name, no "generated with". The commit identity is the one git has.
- **No other repository is named anywhere** in what you write: not in code, comments, documents, commits or your report. Where your brief
  gives you a path to copy from, that path is for you alone, and everything copied is renamed and read line by line.
- **Do not ask, settle.** From the PRD first, then `docs/research/`, then what is usual in the industry. Never against `docs/prd/DECISIONS.md` or
  the rules in `AGENTS.md`, "What never changes". Put each product question you settled into your report in one line: question, answer, why.
- Newest stable versions from the catalog of the root `package.json`. A new outside package is only for what clearly pays off, renowned
  and maintained; look at its page in the registry before you take it. Look an interface up when you are not sure: Solid 2, Huma, Kobalte 2 and
  Tailwind 4 differ from what most examples show.
- **Lowest priority, always** (W12): begin each command that builds, tests or serves with `. <main checkout>/tools/big-work/env.sh`. It also sets the Go cache.
- Go builds use the cache of this work: `export GOCACHE=<work area>/qp-gocache`, where the work area is the folder that holds your worktree. The system disk is small.
- Every rule gets a test. Break it on purpose once and see that the test notices.
- Run only the tests of what you touched. A full run goes through `tools/big-work/heavy.sh COMMAND` (small ones with `LIGHT=1`).
- Ports 3000 to 3002, 5432, 6379, 4222, 8080, 8222, 1025, 8025, 6380 and 9000 are taken by another program on this machine. Take
  others through your own `.env` with a `COMPOSE_PROJECT_NAME` of your own. Stop only what you started, by its id, and stop it when you are done.
- The user of this machine is not there: no command that waits for an answer, nothing outside your worktree and the work area
  beside it, no sending of anything to anybody, no registration with a service.
- When the same thing fails three times, stop and report what you saw.
- **Stop programs by their process id**, never by name (`pkill -f`, `killall`): others run scripts and servers of the same name on this computer.
- **Clean up at once** (W11): remove your stack with its volumes and images (`docker compose down -v --rmi local`), test images and scratch files as soon as you no
  longer need them, and at the latest before the report. Only what you made, each by its name and never by a pattern: the scratch folders are shared, so keep yours in a folder of its own. Set `TMPDIR` to a folder in it before you start browsers, and delete nothing in `/tmp` that does not carry your name: other programs of this computer work there. Your worktree, your branch and the shared Go cache are the coordinator's to remove.
- **Report**: at most 40 lines. Head commit, what is done, what differs from the brief, questions settled, what was not checked, what the
  next slice has to know. Write it to `tasks/reviews/<lane>.md` in your worktree, commit it, and give the same text back.
