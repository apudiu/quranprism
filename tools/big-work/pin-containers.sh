#!/bin/bash
# While the machine is shared (env.sh): the containers of our tests and journeys use the same threads as our programs, since
# neither priority nor taskset reaches them. Nothing is restarted. Ends when the sharing ends.
. "$(dirname "$(readlink -f "$0")")/env.sh"
T="0-$(( $(nproc --all) - 9 ))"; done=" "
while [ "$(date +%s)" -lt "$(cat "$WORK/.shared" 2>/dev/null || echo 0)" ]; do
  for c in $(docker ps -q --filter label=org.testcontainers=true); do
    case $done in *" $c "*) continue;; esac
    docker update --cpuset-cpus "$T" --cpu-shares 256 "$c" >/dev/null 2>&1 && done="$done$c "
  done
  sleep 10
done
