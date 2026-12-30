#!/bin/bash
# Keeps room on the work disk: below 16 GB it trims the Go build cache of this work. Go notes the use of an entry only
# when the last note is an hour old, so what looks unused for less than 90 minutes may be in use: below 12 GB it is 90 minutes, never less.
. "$(dirname "$(readlink -f "$0")")/env.sh"
cd "$WORK"
while :; do
  f=$(df --output=avail -BG "$WORK" | tail -1 | tr -dc 0-9); a=
  [ "$f" -lt 16 ] && a=130; [ "$f" -lt 12 ] && a=90
  [ -n "$a" ] && echo "$(date '+%F %T') $f GB free; older than $a min: $(python3 "$HERE/trim_gocache.py" $a "$GOCACHE")"
  python3 "$HERE/trim_tmp.py"
  sleep 300
done
