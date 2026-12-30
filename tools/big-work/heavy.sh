#!/bin/bash
# usage: heavy.sh COMMAND...   Runs a heavy command (a full integration run, all journeys, a load test) when one of three
# places is free (MERGE=1: a place of its own for the runs before a merge), or a fourth while the machine has room (load below 24, 8 GB of memory). The lock goes with the process, so nothing is left behind by a kill.
# SERVER=1: a place for a server that stays up to look at pages; it does little, and must not stand in the way of tests.
# LIGHT=1: one of four small places, for what takes a minute or two: one package, one web test, lint, types.
. "$(dirname "$(readlink -f "$0")")/env.sh"
D=$WORK/.heavy; mkdir -p "$D"; t=$(date +%s)
idle() { local a b; a=($(head -1 /proc/stat)); sleep 1; b=($(head -1 /proc/stat)); echo $(( (b[4]-a[4]) / $(getconf CLK_TCK) )); }
while :; do
  P="1 2 3"; read -r l _ < /proc/loadavg; m=$(awk "/MemAvailable/{print int(\$2/1048576)}" /proc/meminfo); [ "${l%.*}" -lt 24 ] && [ "$m" -ge 8 ] && P="1 2 3 4"
  # Shared: by the cores that do nothing during a second, since the load also counts whoever only waits.
  [ -z "$SHARED" ] || { P="1 2"; f=$(idle); [ "$f" -ge 6 ] && P="1 2 3"; [ "$f" -ge 9 ] && [ "$m" -ge 13 ] && P="1 2 3 4 5"; }
  [ -z "${MERGE:-}" ] || P=0
  [ -z "${LIGHT:-}" ] || P="a b c d"
  [ -z "${SERVER:-}" ] || P="s1 s2 s3 s4 s5"
  [ -z "$SHARED" ] || [ "$m" -ge $(( ${LIGHT:+-2} + 9 )) ] || P=
  for i in $P; do
    exec 9>"$D/$i"
    if flock -n 9; then echo "heavy: place $i after $(( $(date +%s) - t )) s" >&2; "$@" 9>&-; exit $?; fi
  done
  [ $(( $(date +%s) - t )) -gt 2400 ] && { echo "heavy: no place for 40 minutes" >&2; exit 75; }
  sleep 3
done
