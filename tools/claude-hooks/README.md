# claude-hooks

Repo-local Claude Code hooks wired in `.claude/settings.json`. All warn-only — nothing here ever blocks a tool call. Plain bash, no deps beyond coreutils (jq/python3 optional fallbacks).

| Script | Event | Does |
|--------|-------|------|
| `session-brief.sh` | SessionStart (startup/resume/clear) | Injects the open tasks of `tasks/progress.md`, the memory map, taskcheck warnings, and cross-machine sync status (behind/ahead origin, uncommitted brain files; offline-safe 4s-bounded fetch). |
| `warn-active-task.sh` | PreToolUse (Write\|Edit\|MultiEdit) | Warns when implementation code is edited with no `tasks/T-*.md` at `Status: in progress`; suggests the next free ID. Docs/tasks/memory/markdown exempt. |
| `stop-task-reminder.sh` | Stop | Warns at end of turn when implementation files are dirty but no in-progress task file carries today's `Updated:` date — work moved, handoff state didn't. |
| `taskcheck.sh` | (called by session-brief; also standalone) | Consistency lint: dashboard rows ↔ task files, status vocabulary, stale `in progress` files (>7d), dashboard bloat (>150 lines), size of the files every session loads, memory files missing in the map. Prints next free T-NNN. |

Not hooks, but for work with agents (`docs/BIG-WORK.md`): `watchdog.py` reports agents that stall or loop, `save_reports.py NAME=AGENT` stores the last report of one in `tasks/reviews/`, `agent_health.py` reads a transcript.

The rules are in `tasks/README.md`. System of record is the file-based `tasks/`, not any machine-local agent memory.

Test locally:

```bash
tools/claude-hooks/taskcheck.sh
tools/claude-hooks/session-brief.sh
echo '{"tool_input":{"file_path":"'$PWD'/internal/x.go"}}' | tools/claude-hooks/warn-active-task.sh
```
