#!/bin/bash
# quiet.sh   While it runs, everything of this work gets only the processor time that nobody else wants, and at most
# QUIET_CPUS cores (8): for when the owner uses the computer for something else and the work may go on. Run it in the
# background; when it ends, the limits go. Only programs in the work area, and only test containers of this work: a session of
# tests is ours when a SeaweedFS belongs to it, a stack when it is called qp-*.
. "$(dirname "$(readlink -f "$0")")/env.sh"
CPUS=${QUIET_CPUS:-8}; U=qp-quiet
systemctl --user stop $U.scope 2>/dev/null
systemd-run --user --scope --quiet --collect --unit=$U -p CPUWeight=idle -p CPUQuota=$((CPUS * 100))% sleep infinity & s=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do G=$(systemctl --user show -p ControlGroup --value $U.scope 2>/dev/null); [ -n "$G" ] && break; sleep 0.3; done
G=/sys/fs/cgroup$G; [ -w "$G/cgroup.procs" ] && [ "$G" != /sys/fs/cgroup ] || { echo "no control group to put them in"; kill $s; exit 1; }
seen=" "
ours() {
  local c; for c in $(docker ps -q --filter ancestor=chrislusf/seaweedfs:4.59 2>/dev/null); do docker inspect -f '{{index .Config.Labels "org.testcontainers.sessionId"}}' "$c" 2>/dev/null; done | grep . | sort -u |
    while read -r one; do docker ps -q --filter "label=org.testcontainers.sessionId=$one"; done
  docker ps --format '{{.ID}} {{.Label "com.docker.compose.project"}}' | awk '$2 ~ /^qp-/{print $1}'
}
end() {
  trap - EXIT INT TERM
  # Back to where this script runs, then the limits of the containers go.
  local home; home=/sys/fs/cgroup$(cut -d: -f3 /proc/$$/cgroup)
  for p in $(cat "$G/cgroup.procs" 2>/dev/null); do [ "$p" = "$s" ] || echo "$p" >"$home/cgroup.procs" 2>/dev/null; done
  for c in $(ours); do docker update --cpu-shares 1024 --cpus 0 "$c" >/dev/null 2>&1; done
  systemctl --user stop $U.scope 2>/dev/null; exit 0
}
trap end EXIT INT TERM
echo "quiet since $(date +%H:%M), at most $CPUS cores"
while :; do
  for d in /proc/[0-9]*; do
    p=${d#/proc/}; [ "$p" != $$ ] || continue
    case $(readlink "$d/cwd" 2>/dev/null) in "$WORK"|"$WORK"/*) grep -qF "$U.scope" "$d/cgroup" 2>/dev/null || echo "$p" >"$G/cgroup.procs" 2>/dev/null;; esac
  done
  for c in $(ours); do case $seen in *" $c "*) ;; *) docker update --cpu-shares 2 --cpus 1 "$c" >/dev/null 2>&1 && seen="$seen$c ";; esac; done
  sleep 2
done
