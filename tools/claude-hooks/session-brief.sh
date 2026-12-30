#!/usr/bin/env bash
# SessionStart hook: surface repo task state + memory index so a fresh session/machine
# starts with them in context. stdout is injected as context.
set -uo pipefail

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$root" ] || exit 0
pg="$root/tasks/progress.md"
[ -f "$pg" ] || exit 0

echo "## Repo task state — from tasks/progress.md (read before implementing)"
echo
# Only the open tasks: every session pays for what is printed here.
awk '/^## Active Tasks/{p=1} /^## Planned/{p=0} /^## Deferred/{p=0} /^## Notes/{p=0} p && /^\|/' "$pg"
echo "Backlog, project state and gotchas: tasks/progress.md, when you need them."

if [ -f "$root/MEMORY.md" ]; then
  echo
  echo "## Memory map — open only the file that fits your work, and check a fact against the code"
  awk '/^## Index/{p=1; next} p && NF' "$root/MEMORY.md" | sed -E 's/\[([^]]+)\]\(memory\/[^)]*\)/\1/'
  echo "(files: memory/<name>.md)"
fi

# Consistency warnings + next free ID.
if [ -x "$root/tools/claude-hooks/taskcheck.sh" ]; then
  echo
  "$root/tools/claude-hooks/taskcheck.sh"
fi

# Cross-machine sync status (offline-safe: fetch bounded at 4s, network failures silent).
branch="$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null)"
if [ -n "$branch" ] && [ "$branch" != "HEAD" ]; then
  if timeout 4 git -C "$root" fetch -q origin "$branch" 2>/dev/null; then
    counts="$(git -C "$root" rev-list --left-right --count "origin/$branch...HEAD" 2>/dev/null)"
    behind="${counts%%	*}"; ahead="${counts##*	}"
    [ "${behind:-0}" -gt 0 ] 2>/dev/null && echo "sync: local is $behind commit(s) BEHIND origin/$branch — 'git pull' before resuming; another machine may hold newer task/memory state."
    [ "${ahead:-0}" -gt 0 ] 2>/dev/null && echo "sync: local is $ahead commit(s) ahead of origin/$branch — push before switching machines or this progress is stranded here."
  elif ! git -C "$root" rev-parse -q --verify "refs/remotes/origin/$branch" >/dev/null 2>&1; then
    echo "sync: branch '$branch' has no origin counterpart (never pushed, or offline on a fresh branch) — everything on it, incl. task/memory state, is stranded on this machine until pushed."
  fi
fi
if [ -n "$(git -C "$root" status --porcelain -- tasks memory MEMORY.md 2>/dev/null)" ]; then
  echo "sync: uncommitted tasks/ or memory/ changes — they do NOT travel to other machines until committed + pushed (with the work they describe)."
fi

echo
echo "Rules for tasks: tasks/README.md. No implementation edit without a task file 'in progress', except very simple work (docs/REVIEWS.md). The files in tasks/ are the record, not the harness task list."
