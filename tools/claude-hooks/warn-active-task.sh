#!/usr/bin/env bash
# PreToolUse (Write|Edit|MultiEdit) warn-only guard.
# Nudges when editing IMPLEMENTATION code with no active task file
# (no tasks/T-*.md marked "Status: in progress"). Warn-only: NEVER blocks —
# always exits 0. Docs/tasks/memory/.claude/markdown edits are exempt.
# See tasks/README.md.
set -uo pipefail

input="$(cat)"

# Pull tool_input.file_path out of the hook JSON. Prefer jq, then python3, then a
# grep/sed fallback, so it still runs on a bare machine.
extract_path() {
  if command -v jq >/dev/null 2>&1; then
    printf '%s' "$input" | jq -r '.tool_input.file_path // empty' 2>/dev/null && return
  fi
  if command -v python3 >/dev/null 2>&1; then
    printf '%s' "$input" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("tool_input",{}).get("file_path",""))' 2>/dev/null && return
  fi
  printf '%s' "$input" | grep -oE '"file_path"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 |
    sed -E 's/^"file_path"[[:space:]]*:[[:space:]]*"//; s/"$//'
}
fp="$(extract_path)"
[ -n "$fp" ] || exit 0 # no path to classify -> stay silent (fail open; warn-only)

root="${CLAUDE_PROJECT_DIR:-$(git -C "$(dirname "$fp")" rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$root" ] || exit 0

# Repo-relative path; ignore edits outside the repo.
case "$fp" in
  "$root"/*) rel="${fp#"$root"/}" ;;
  *) exit 0 ;;
esac

# Exempt: docs / tasks / memory / .claude / the hooks themselves / any markdown.
# (Creating the task file must never be discouraged.)
case "$rel" in
  tasks/* | docs/* | memory/* | .claude/* | tools/claude-hooks/* | *.md) exit 0 ;;
esac

# Active task present? Any tasks/T-*.md whose header says "Status: in progress".
if grep -liE '^status:[[:space:]]*in[- ]progress' "$root"/tasks/T-*.md >/dev/null 2>&1; then
  exit 0
fi

# Compute the next free T-NNN so the nudge is directly actionable. Shipped
# tasks' files are deleted, so also scan progress.md — IDs are never reused.
last=$( { ls "$root"/tasks/T-*.md 2>/dev/null; grep -oE 'T-[0-9]+' "$root/tasks/progress.md" 2>/dev/null; } | grep -oE 'T-[0-9]+' | sort -t- -k2 -n | tail -1 | cut -d- -f2)
next=$(printf 'T-%03d' "$(( 10#${last:-0} + 1 ))")

# No active task -> warn (no double quotes in the message so the no-jq JSON fallback stays valid).
warn="Task-tracking: editing $rel but no tasks/T-NNN file is marked Status: in progress. Per tasks/README.md, copy tasks/_TEMPLATE.md to tasks/$next-<slug>.md (Status: in progress) and add the dashboard row before continuing. Docs/memory edits and very simple work (docs/REVIEWS.md) are exempt."

if command -v jq >/dev/null 2>&1; then
  jq -cn --arg m "$warn" \
    '{systemMessage:$m, hookSpecificOutput:{hookEventName:"PreToolUse", additionalContext:$m}}'
else
  printf '{"systemMessage":"%s","hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"%s"}}\n' "$warn" "$warn"
fi
exit 0
