<!--
Per-task handoff file. Copy to tasks/T-NNN-<slug>.md (next free NNN) to start a task,
add a dashboard row in tasks/progress.md, set Status: in progress.
Self-contained: a fresh agent on another machine must be able to resume from this file alone.
Keep terse. When the task ships: fold the outcome into progress.md → Project State
(max 2 lines — detail belongs in the commit message / an ADR), then DELETE this file
and remove its dashboard row. Run tools/claude-hooks/taskcheck.sh to verify consistency.
-->

# T-NNN · <task title>

Status: planned <!-- planned | in progress | blocked | in review | deferred -->
Owner/Machine: <who@machine>
Started: YYYY-MM-DD · Updated: YYYY-MM-DD
Branch: <git branch> · Dashboard: [progress.md](./progress.md)

## Goal

What "done" looks like — the acceptance bar. 1–3 sentences.

## Scope guard

What this task deliberately does NOT include (stops scope creep; spin-off → new task).

## Context

Why this task exists, constraints, links to PRD requirement IDs / DECISIONS.md entries / ADRs. Enough for a cold start.

## Plan / Checklist

- [ ] step
- [x] done step _(commit <sha>)_

## Current state → next action

Where things stand right now and the **exact next action**. This is the resume anchor — keep it accurate, update before ending every session.

## Decisions (task-local)

Transient choices for THIS task only. Product decisions → `docs/prd/DECISIONS.md` (never guess — `OPEN-QUESTIONS.md` first). Durable engineering decisions → `docs/decisions/` ADR (link here).

- Chose X over Y because Z.

## Blockers / open questions

- none

## Verification

How to prove the task works end-to-end (commands + expected output).

```
<command>
# expected: <result>
```

## Key files

- `path/to/file` — role
