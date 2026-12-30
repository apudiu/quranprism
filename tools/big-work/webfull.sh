#!/bin/bash
# usage: webfull.sh NAME   In wt-web: all web checks (NAME.out). Page weights and journeys in a browser belong here too, once there are some.
. "$(dirname "$(readlink -f "$0")")/env.sh"
N=$1; cd $WORK
W=wt-web timeout 1500 $HERE/reweb.sh "$N" > "$N.out" 2>&1; cat "$N.out"
