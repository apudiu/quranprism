# Sourced by the scripts beside it. Nothing here names a machine: the work area lies beside the main checkout.
# REPO main checkout · WORK area for worktrees, logs, scratch (never in /tmp) · TRUNK branch the work is merged into, never dev or main
# LOG the log of the work. Each can be set from outside; TRUNK and LOG are named in $WORK/work.env while a big work goes on.
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
REPO=${QP_REPO:-$(cd "$(git -C "$HERE" rev-parse --path-format=absolute --git-common-dir)/.." && pwd)}
WORK=${QP_WORK:-$(dirname "$REPO")/.qp-work}
[ ! -r "$WORK/work.env" ] || . "$WORK/work.env"
TRUNK=${QP_TRUNK:-}
LOG=${QP_LOG:-}
case $TRUNK in dev|main) echo "$TRUNK is not the branch of a big work" >&2; exit 1;; esac
export GOCACHE=${QP_GOCACHE:-$WORK/qp-gocache}  # beside the worktrees: the system disk is small
export PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-$([ -d "$WORK/ms-playwright" ] && echo "$WORK/ms-playwright" || echo "$HOME/.cache/ms-playwright")}  # WebKit for the phone journeys
export GOLANGCI_LINT_CACHE=$GOCACHE/golangci RYUK_RECONNECTION_TIMEOUT=5m PATH=$PATH:$HOME/go/bin
# While somebody else needs this machine: `date -d '08:15' +%s > $WORK/.shared`. Until then what these scripts start has a low
# priority, leaves eight processor threads alone, and with a file $WORK/.no-gpu also the graphics card. Ends by itself. Beside it run
# lower.py, for what is started without these scripts, and pin-containers.sh, for the containers of the tests.
SHARED=; [ -r "$WORK/.shared" ] && [ "$(date +%s)" -lt "$(cat "$WORK/.shared")" ] && SHARED=1
if [ -n "$SHARED" ]; then
  taskset -cp "0-$(( $(nproc --all) - 9 ))" $$ >/dev/null 2>&1; renice -n 19 -p $$ >/dev/null 2>&1; ionice -c3 -p $$ >/dev/null 2>&1
  [ ! -e "$WORK/.no-gpu" ] || export E2E_CHROME=$HERE/chrome-no-gpu.sh
fi
