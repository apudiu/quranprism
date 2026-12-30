#!/usr/bin/env bash
# Saves uncommitted work as commits under refs/wip/*, through a temporary index,
# so no checkout, real index or branch is touched. Ignored files (.env) stay out.
. "$(dirname "$(readlink -f "$0")")/env.sh"
S=$WORK
G="git -c core.fsync=all -c gc.auto=0"
save() { # name, worktree, base commit or empty, pathspecs... or --pathspec-from-file=FILE
  local name=$1 wt=$2 base=$3; shift 3
  local idx prev tree c; idx=$(mktemp -u "$S/.idx.XXXXXX")
  local run="env GIT_INDEX_FILE=$idx GIT_DIR=$REPO/.git GIT_WORK_TREE=$wt $G"
  cd "$wt" || return 1
  # A copy of the real index knows which files are unchanged, so they are not read again.
  if [ -n "$base" ]; then cp -p "$(git rev-parse --git-path index)" "$idx" 2>/dev/null || $run read-tree "$base" || { rm -f "$idx"; return 1; }; fi
  [[ $1 == --pathspec-from-file=* ]] || set -- -- "$@"
  if ! $run add -A "$@" 2>"$S/.snap-err"; then
    echo "SNAPSHOT FAILED $name: $(tail -1 "$S/.snap-err")"; rm -f "$idx" "$idx.lock"; return 1
  fi
  tree=$($run write-tree); rm -f "$idx"
  prev=$($G -C $REPO rev-parse -q --verify "refs/wip/$name")
  [ -n "$prev" ] && [ "$($G -C $REPO rev-parse "$prev^{tree}")" = "$tree" ] && return 0
  c=$($G -C $REPO commit-tree "$tree" ${base:+-p "$base"} ${prev:+-p "$prev"} -m "wip: $name $(date '+%F %T')") || return 1
  $G -C $REPO update-ref "refs/wip/$name" "$c" && [ -n "$VERBOSE" ] && echo "saved $name ${c:0:8}"
  return 0
}
once() {
  save main "$REPO" "$(git -C $REPO rev-parse HEAD)" .
  for w in "$S"/wt-*/; do w=${w%/}; [ -e "$w/.git" ] && save "$(basename "$w")" "$w" "$(git -C "$w" rev-parse HEAD)" .; done
  save scratch "$S" "" ':(glob)*.txt' ':(glob)*.out' ':(glob)*.integ'
  # What a builder prepares beside its worktree while tests run in it (build-*/edit*), and its probes.
  save builds "$S" "" ':(glob)build-*/edit*/**' ':(glob)build-*/edit*.json' ':(glob)build-*/*.py' ':(glob)build-*/*.sh' ':(glob)build-*/*.ts'
  # The probes, faults and results of whoever is at work now, small files only,
  # without whole copies of the sources (src*).
  (cd "$S" && find build-*/ review-*/ -type f -size -300k -mmin -600 \( -name '*.go' -o -name '*.json' -o -name '*.py' -o -name '*.sh' -o -name '*.ts' -o -name '*.md' -o -name '*.txt' -o -name '*.log' -o -name '*.out' \) -not -path '*/node_modules/*' -not -path 'build-*/src*/*' -not -path 'review-*/src*/*' -not -path '*/dist*' 2>/dev/null | GIT_DIR=$REPO/.git GIT_WORK_TREE=$S git check-ignore --no-index -v -n --stdin | sed -n 's/^::\t//p') >"$S/.notes"
  [ -s "$S/.notes" ] && save notes "$S" "" "--pathspec-from-file=$S/.notes"
  [ -n "$(ls -A "$S/plans" 2>/dev/null)" ] && save plans "$S/plans" "" .
  # Off-machine copy. Fast-forward only, own wip/ branches, never feat/dev/main.
  local specs=() r
  for r in $(git -C $REPO for-each-ref --format='%(refname:lstrip=2)' refs/wip); do specs+=("refs/wip/$r:refs/heads/wip/$r"); done
  if GIT_TERMINAL_PROMPT=0 timeout 120 git -C $REPO push -q origin "${specs[@]}" 2>"$S/.push-err"; then echo "$(date '+%F %T') ok"; else echo "$(date '+%F %T') PUSH FAILED: $(tail -1 "$S/.push-err")"; fi
}
if [ "$1" = loop ]; then while true; do once >> "$S/snapshot.log" 2>&1; sleep 300; done; else VERBOSE=1 once; fi
