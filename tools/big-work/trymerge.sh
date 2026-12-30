#!/bin/bash
# usage: trymerge.sh BRANCH "message" WORKTREE...   Makes a committed trial merge of BRANCH with the trunk; openapi.json is
# regenerated, any other conflict stops it.
. "$(dirname "$(readlink -f "$0")")/env.sh"
set -eu
[ -n "$TRUNK" ] && [ -n "$LOG" ] || { echo "QP_TRUNK and QP_LOG have to be set"; exit 1; }
B=$1; M=$2; shift 2; O=packages/api-client/openapi.json; T=$LOG
first=""
for w in "$@"; do
  cd "$WORK/$w"; if git rev-parse -q --verify MERGE_HEAD >/dev/null; then git merge --abort; fi
  test -z "$(git status --porcelain)" || { echo "$w is not clean"; exit 1; }
  if [ -n "$first" ]; then git checkout -q --detach "$first"; echo "$w at $(git log -1 --format='%h %s')"; continue; fi
  git checkout -q --detach "$TRUNK"
  if ! git merge --no-ff --no-commit "$B" >/dev/null 2>&1; then
    bad=$(git diff --name-only --diff-filter=U | grep -vxF -e "$O" -e "$T" || true); [ -z "$bad" ] || { echo "CONFLICT: $bad"; exit 1; }
    git checkout -q "$TRUNK" -- "$O"
  fi
  git checkout -q "$TRUNK" -- "$T"   # the orchestration log is written on the trunk only
  (cd apps/api && go run ./cmd/qp openapi 2>/dev/null) > "$WORK/oa.json"
  python3 -c "import json,sys;json.load(open('$WORK/oa.json'))"; cp "$WORK/oa.json" "$O"; git add -A
  git commit -qm "$M"; first=$(git rev-parse HEAD); echo "$w at $(git log -1 --format='%h %s')"
done
