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
# The owner's own programs come first (W12): what these scripts start has the lowest priority for processor and disk. While the
# owner uses this machine, `date -d '+6 hours' +%s > $WORK/.shared`: until then it also keeps to the slow cores (or to those
# in $WORK/.shared-cores, such as 8-19), and with a file $WORK/.no-gpu off the graphics card. Beside it runs lower.py, for containers and for what is started otherwise.
# The owner can lift that for one session: a time in $WORK/.normal, as in .shared, and lower.py does not run.
[ -r "$WORK/.normal" ] && [ "$(date +%s)" -lt "$(cat "$WORK/.normal")" ] || { renice -n 19 -p $$; ionice -c3 -p $$; } >/dev/null 2>&1
SHARED=; [ -r "$WORK/.shared" ] && [ "$(date +%s)" -lt "$(cat "$WORK/.shared")" ] && SHARED=1
if [ -n "$SHARED" ]; then
  taskset -cp "$(cat "$WORK/.shared-cores" 2>/dev/null || cat /sys/devices/cpu_atom/cpus 2>/dev/null || echo "0-$(( $(nproc --all) - 9 ))")" $$ >/dev/null 2>&1
  [ ! -e "$WORK/.no-gpu" ] || export E2E_CHROME=$HERE/chrome-no-gpu.sh
fi
