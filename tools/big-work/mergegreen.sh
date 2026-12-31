#!/bin/bash
# usage: mergegreen.sh BRANCH "message" WORKTREE TESTED RESULT...   Merges BRANCH into the trunk and pushes, but only if every
# RESULT file is green and nothing except documents differs from the commit TESTED on which they were made.
# With WEB_TESTED=COMMIT and WEB_RESULT=FILE the web part was tested on a commit of its own: TESTED then answers for everything
# but the web, WEB_TESTED for the web, and both for the description of the API.
# This has to be a script: `set -e` is ignored in commands given to the Bash tool.
. "$(dirname "$(readlink -f "$0")")/env.sh"
set -euo pipefail
[ -n "$TRUNK" ] || { echo "REFUSED: QP_TRUNK does not name the branch of the work"; exit 1; }
B=$1; M=$2; W=$3; T=$4; shift 4; cd "$WORK"; R=$REPO
[ $# -gt 0 ] || { echo "no result file"; exit 1; }
WT=${WEB_TESTED:-}; WF=${WEB_RESULT:-}; [ -z "$WT" ] || { grep -q '^typecheck 0' "$WF" && grep -q '^unit 0' "$1"; } || { echo "REFUSED: results of the wrong kind"; exit 1; }
for f in "$@" ${WF:+"$WF"}; do
  t=$T; [ "$f" != "$WF" ] || t=$WT
  grep -qx DONE "$f" || { echo "REFUSED: $f is not finished"; exit 1; }
  made=$(head -1 "$f" | cut -d' ' -f1); [[ ${#made} -ge 7 && $t == "$made"* ]] || { echo "REFUSED: $f was not made on $t"; exit 1; }
  if grep -qE '^FAIL|^--- FAIL|Failed Tests|[0-9]+ failed' "$f"; then echo "REFUSED: failures in $f"; exit 1; fi
  bad=$(grep -E '^(build\+vet|lint|sqlc|openapi|unit|integration|install|generate|test|typecheck|build [a-z]+) [0-9]+' "$f" | grep -vE ' 0( ok=[0-9]+)?$' || true)
  [ -z "$bad" ] || { echo "REFUSED: $f: $bad"; exit 1; }
  n=$(grep -cE '^(unit|integration|test|lint) 0' "$f"); [ "$n" -ge 2 ] || { echo "REFUSED: $f holds too few results"; exit 1; }
done
cd "$R"; [ "$(git branch --show-current)" = "$TRUNK" ]; [ -z "$(git status --porcelain)" ] || { echo "REFUSED: main checkout is not clean"; exit 1; }
"$HERE/trymerge.sh" "$B" "$M" "$W"
N=$(git -C "$WORK/$W" rev-parse HEAD)
other=$(git diff --name-only "$T" "$N" | grep -vE '^(docs|tasks|memory|tools/(big-work|claude-hooks))/|(^|/)(AGENTS|CLAUDE|MEMORY)\.md$' || true)
# Go and web do not meet except in openapi.json. What the other side got on the trunk meanwhile was tested there, so it may
# differ if this branch changes nothing on that side, and if the description of the API is the one that was tested.
if [ -n "$WT" ]; then
  WEB='^(apps/(web|admin)|packages)/'; API=packages/api-client/openapi.json
  # The server run does not use make or the CI file, the web run goes through make: they count as tested if they are the same there.
  ! git diff --quiet "$WT" "$N" -- Makefile .github/workflows || other=$(grep -vE '^(Makefile|\.github/workflows/.*)$' <<<"$other" || true)
  other=$( { grep -vE "$WEB" <<<"$other"; git diff --name-only "$T" "$N" -- "$API"; git diff --name-only "$WT" "$N" | grep -E "$WEB"; } | grep . || true)
elif [ -n "$other" ]; then
  WEB='^(apps/(web|admin)|packages)/'; mine=$(git diff --name-only "$N^1" "$N" | grep -vE '^(docs|tasks|memory)/' || true)
  if git diff --quiet "$T" "$N" -- packages/api-client/openapi.json; then
    if ! grep -qE "$WEB" <<<"$mine"; then other=$(grep -vE "$WEB" <<<"$other" || true)
    elif ! grep -qvE "$WEB" <<<"$mine"; then other=$(grep -E "$WEB" <<<"$other" || true); fi
  fi
fi
[ -z "$other" ] || { echo "REFUSED: not what was tested: $other"; exit 1; }
if git log --format=%B "$TRUNK..$N" | grep -niE 'claude|co-authored-by|generated with|🤖'; then echo "REFUSED: traces in a message"; exit 1; fi
git merge -q --ff-only "$N"; git push -q origin "$TRUNK"; git log -1 --format='merged %h %s'
