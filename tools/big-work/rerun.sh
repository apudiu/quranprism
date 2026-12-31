#!/bin/bash
# rerun.sh NAME: every Go check on the clean checkout wt-check, changing nothing in git
. "$(dirname "$(readlink -f "$0")")/env.sh"
L=$WORK/rerun-$1; mkdir -p $L; cd $WORK/wt-check/apps/api || exit 1
git log -1 --format='%h %s'
(go build ./... && go vet ./... && go vet -tags=integration ./...; echo "build+vet $?") &
(golangci-lint run --allow-parallel-runners ./... >$L/lint.log 2>&1; echo "lint $?") &
(go run "github.com/sqlc-dev/sqlc/cmd/sqlc@$(sed -n 's/^SQLC_VERSION := //p' ../../Makefile)" diff >$L/sqlc.log 2>&1; echo "sqlc $?"; go run ./cmd/qp openapi 2>/dev/null | cmp - ../../packages/api-client/openapi.json; echo "openapi $?") &
(timeout 900 go test -count=1 ./... >$L/unit.log 2>&1; echo "unit $? ok=$(grep -c '^ok' $L/unit.log)") &
(timeout 7200 go test -count=1 -timeout 75m -p 4 -tags=integration ./... >$L/integ.log 2>&1; echo "integration $? ok=$(grep -c '^ok' $L/integ.log)") &
wait
grep -hE '^(FAIL|--- FAIL|panic)|_test.go:[0-9]+:' $L/unit.log $L/integ.log | head -20
git status --short | head; echo "DONE"
