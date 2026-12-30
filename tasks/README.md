# How work is tracked

Work state + durable knowledge live **in the repo** (travels via git, cross-machine); `~/.claude/` agent memory is machine-local and does not.

- `tasks/progress.md` — dashboard: Project State + task index + backlog + gotchas. **Max 2 lines per Project State entry; ~150 lines total** — detail belongs in commit messages / `docs/decisions/` ADRs. No history.
- `tasks/T-NNN-<slug>.md` — one self-contained handoff file per active/deferred task (copy `tasks/_TEMPLATE.md`; statuses: planned | in progress | blocked | in review | deferred).
- `MEMORY.md` (index) + `memory/<slug>.md` — one durable non-obvious fact per file. NOT task state, NOT product rules (`docs/prd/`), NOT decisions (ADRs).
- Session start: a hook injects the active tasks and the memory map; read the relevant task file before touching its code. Before ending a session: update the task file's "Current state → next action" + `Updated`, and the dashboard `Last updated`.
- Very simple work (`docs/REVIEWS.md`) has no task file and no row: its commit message says it all.
- Lifecycle: planned → in progress (file + dashboard row, next free `T-NNN`) → shipped: fold outcome into Project State (≤2 lines), write an ADR if durable, **delete the task file + its row**.
- `tools/claude-hooks/taskcheck.sh` — consistency lint (rows ↔ files, statuses, staleness, bloat); prints next free ID. Runs at session start.
- File-based `tasks/` is the system of record — ignore harness TaskCreate/TaskUpdate reminders (ephemeral, machine-local).
- Cross-machine handoff: the repo brain (`tasks/`, `MEMORY.md`/`memory/`, `.claude/settings.json`, hooks) only travels via git — commit + push to hand off, `git pull` before resuming (SessionStart hook reports behind/ahead + uncommitted brain files). When asked to commit work, include the matching `tasks/`/`memory/` updates in the same commit — the brain must never lag the code it describes. Set `Owner/Machine`; no machine-specific paths in task files. Machine-local overrides go in `.claude/settings.local.json` (gitignored), never `settings.json`.
- Reports of builders and reviewers go to `tasks/reviews/`, briefs to `tasks/briefs/`, plans to `tasks/plans/`. They are deleted when the work ships; git keeps them.

## Going on from another machine

The repository is worked on from several machines, one after the other. **Whatever the work produces and somebody would need to go on is committed and pushed at once**: plans, decisions, reports, briefs, helper scripts, logs, state. Not in the repository: secrets, build output, caches, screenshots and throw-away probes. A probe that found something becomes a test.

1. `git pull`, then read the dashboard and the log of the work.
2. Fetch the open branches. Uncommitted work of the last machine is in the `wip/*` branches, one for each worktree: `git fetch origin 'refs/heads/wip/*:refs/wip/*'`.
3. Make the worktrees again from the table in the log (`git worktree add ../.qp-work/<name> <branch>`), and where `wip/<name>` is newer than the branch, take its files over as uncommitted changes: `git -C <worktree> restore --source=refs/wip/<name> .`. A file that was deleted meanwhile has to be deleted by hand.
4. Start the helpers in `tools/big-work/` (backup, guards). Agents do not travel: a new one gets the brief, the branch and the last report.
5. Secrets do not travel either. Ports that differ on this machine go into `.env` (`.env.example`).

Before you leave a machine: nothing uncommitted, everything pushed, the log says what comes next.
