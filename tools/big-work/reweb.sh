#!/bin/bash
# reweb.sh NAME: every web check on the clean checkout ${W:-wt-check}
. "$(dirname "$(readlink -f "$0")")/env.sh"
L=$WORK/rerun-$1; mkdir -p $L; cd $WORK/${W:-wt-check} || exit 1
git log -1 --format='%h %s'
bun install --frozen-lockfile >$L/install.log 2>&1; echo "install $?"
(cd packages/api-client && bun run generate >$L/gen.log 2>&1; echo "generate $?")
(bun run lint >$L/lint.log 2>&1; echo "lint $?") & (bun run typecheck >$L/types.log 2>&1; echo "typecheck $?") & (bun run test >$L/test.log 2>&1; echo "test $?") & wait
export VITE_WEB_URL=${VITE_WEB_URL:-https://quranprism.example}  # the admin app does not build without one
for a in web admin; do (bun run --filter @qp/$a build >$L/build-$a.log 2>&1; echo "build $a $?") & done; wait
grep -hE 'Tests +[0-9]' $L/test.log; git status --short | head; echo DONE
