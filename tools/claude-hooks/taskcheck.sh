#!/usr/bin/env bash
# Task-system consistency lint. Warn-only: always exits 0.
# Run standalone (`tools/claude-hooks/taskcheck.sh`) or via the SessionStart hook.
# Checks: dashboard rows <-> task files, status vocabulary, stale in-progress files,
# dashboard bloat, size of what every session loads, memory map. Also prints the next free T-NNN.
set -uo pipefail

root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -n "$root" ] && [ -f "$root/tasks/progress.md" ] || exit 0
pg="$root/tasks/progress.md"
warned=0
warn() { echo "taskcheck: $*"; warned=1; }

# Every task file has a dashboard row, valid status, fresh Updated date.
for f in "$root"/tasks/T-*.md; do
  [ -e "$f" ] || continue
  base="$(basename "$f")"
  grep -qF "$base" "$pg" || warn "$base has no row in progress.md"

  status="$(grep -m1 -iE '^status:' "$f" | sed -E 's/^[Ss]tatus:[[:space:]]*//; s/[[:space:]]*(<!--.*)?$//')"
  case "$status" in
    planned|"in progress"|blocked|"in review"|deferred) ;;
    *) warn "$base has invalid status '$status' (allowed: planned | in progress | blocked | in review | deferred)" ;;
  esac

  if [ "$status" = "in progress" ]; then
    upd="$(grep -m1 -oE 'Updated:[[:space:]]*[0-9]{4}-[0-9]{2}-[0-9]{2}' "$f" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}')"
    if [ -n "$upd" ]; then
      age=$(( ( $(date +%s) - $(date -d "$upd" +%s 2>/dev/null || echo 0) ) / 86400 ))
      [ "$age" -gt 7 ] && warn "$base is 'in progress' but Updated is ${age}d old — refresh or defer it"
    else
      warn "$base missing 'Updated: YYYY-MM-DD'"
    fi
  fi
done

# Every dashboard file link points at an existing file.
grep -oE '\]\(\./T-[^)]+\.md\)' "$pg" | sed -E 's/^\]\(\.\///; s/\)$//' | sort -u | while read -r link; do
  [ -f "$root/tasks/$link" ] || echo "taskcheck: progress.md links $link but the file does not exist (shipped? remove the row)"
done

# Bloat guard — the dashboard must stay skimmable.
lines=$(wc -l < "$pg")
[ "$lines" -gt 150 ] && warn "progress.md is ${lines} lines (>150) — compress Project State (2-line max per entry, detail into ADRs/commits)"

# Every session loads these, so they stay maps. Characters, not lines.
small() { local n; [ -f "$root/$1" ] || return 0; n=$(wc -m < "$root/$1"); [ "$n" -le "$2" ] || warn "$1 has $n characters (limit $2): $3"; }
small AGENTS.md 7000 "move details into the file its map names"
small MEMORY.md 5000 "one short line for each fact, saying when to open it"
small apps/api/AGENTS.md 12000 "move details into docs/ or memory/"
small apps/web/AGENTS.md 12000 "move details into docs/ or memory/"
awk '/^## Index/{p=1} p && length($0) > 170 {print "taskcheck: MEMORY.md, line too long: " substr($0, 1, 60)}' "$root/MEMORY.md" 2>/dev/null
for f in "$root"/memory/*.md; do
  [ -e "$f" ] || continue
  grep -qF "(memory/$(basename "$f"))" "$root/MEMORY.md" || warn "memory/$(basename "$f") is missing in the map MEMORY.md"
done

# Next free ID (handy when starting a task). Shipped tasks' files are deleted,
# so also scan progress.md mentions — IDs are never reused.
last=$( { ls "$root"/tasks/T-*.md 2>/dev/null; grep -oE 'T-[0-9]+' "$pg"; } | grep -oE 'T-[0-9]+' | sort -t- -k2 -n | tail -1 | cut -d- -f2)
printf 'taskcheck: next free task ID: T-%03d\n' "$(( 10#${last:-0} + 1 ))"

exit 0
