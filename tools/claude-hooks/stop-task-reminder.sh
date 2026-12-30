#!/usr/bin/env bash
# Stop hook: end-of-turn nudge to keep the repo brain current. Warn-only: never
# blocks, always exits 0, never emits decision:block (no loop risk).
# Warns when implementation files are dirty but every in-progress task file has a
# stale Updated date — i.e. work happened, handoff state didn't move.
set -uo pipefail

cat >/dev/null # drain hook JSON; unused

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$root" ] || exit 0

# Dirty implementation files? (exclude the brain + markdown — same class the PreToolUse guard exempts)
impl="$(git -C "$root" status --porcelain 2>/dev/null | awk '{print $NF}' \
  | grep -vE '^(tasks/|docs/|memory/|\.claude/|tools/claude-hooks/)' | grep -v '\.md$' | head -1)"
[ -n "$impl" ] || exit 0

today="$(date +%F)"
fresh=0; active=0
for f in "$root"/tasks/T-*.md; do
  [ -e "$f" ] || continue
  grep -qiE '^status:[[:space:]]*in[- ]progress' "$f" || continue
  active=1
  grep -qE "Updated:[[:space:]]*$today" "$f" && fresh=1
done
# Fine if: some in-progress task was touched today, or nothing is active (PreToolUse guard owns that case).
{ [ "$fresh" -eq 1 ] || [ "$active" -eq 0 ]; } && exit 0

warn="Task-tracking: implementation files are modified (e.g. $impl) but no in-progress tasks/T-*.md has Updated: $today. Refresh the task file's 'Current state -> next action' + Updated date (and progress.md 'Last updated') so another machine can resume."

if command -v jq >/dev/null 2>&1; then
  jq -cn --arg m "$warn" '{systemMessage:$m}'
else
  printf '{"systemMessage":"%s"}\n' "$warn"
fi
exit 0
