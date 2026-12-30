#!/bin/bash
# usage: integ.sh NAME [WORKTREE]   Only the integration tests, for when the rest has passed. Result in NAME.integ
. "$(dirname "$(readlink -f "$0")")/env.sh"
set -u; cd $WORK/${2:-wt-check}/apps/api || exit 1
git log -1 --format='%h %s'; go test -count=1 -timeout 75m -tags=integration -p 3 ./... > "$WORK/$1.integ" 2>&1; echo "integration $? ok=$(grep -c '^ok' "$WORK/$1.integ")"
grep -E '^(--- FAIL|FAIL|panic)|_test.go:[0-9]+:' "$WORK/$1.integ" | head -30
