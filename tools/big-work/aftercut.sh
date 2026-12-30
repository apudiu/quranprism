#!/bin/bash
# aftercut.sh: read-only check after a power cut. Changes nothing in the repository.
. "$(dirname "$(readlink -f "$0")")/env.sh"
export GIT_OPTIONAL_LOCKS=0; R=$REPO; W=$WORK; T=$(mktemp -d); cd $R
echo "now $(date '+%F %T'), up since $(uptime -s), last entry before: $(journalctl -b -1 -n 1 --no-pager -o short-iso | cut -c1-25)"
journalctl -b 0 -k --no-pager | grep -iE 'I/O error|ext4.*error|corrupt' | cut -c1-140 | head -5
git fsck --full --no-dangling 2>&1 | tail -5; echo "fsck exit ${PIPESTATUS[0]}"
find .git \( -name '*.lock' -o -name 'tmp_obj_*' \) | head; find .git -type f -size 0 | grep -v /logs/
git status -sb | head -5; git stash list
git ls-remote --heads origin > $T/r || echo "GITHUB NOT REACHED"
echo "$TRUNK $(git rev-parse --short "$TRUNK") github $(awk -v n="refs/heads/$TRUNK" '$2==n{print substr($1,1,7)}' $T/r)"
for d in $W/wt-*/; do w=$(basename $d); I=$T/i; cp "$(git -C $d rev-parse --git-path index)" $I 2>/dev/null; GIT_INDEX_FILE=$I git -C $d add -A 2>$T/e || { echo "$w ADD FAILED $(head -1 $T/e)"; continue; }
  t=$(GIT_INDEX_FILE=$I git -C $d write-tree); b=$(git rev-parse -q --verify refs/wip/$w); g=$(awk -v n=refs/heads/wip/$w '$2==n{print $1}' $T/r)
  echo "$w $(git -C $d branch --show-current) head $(git -C $d log -1 --format='%h %cd' --date=format:%H:%M) changed=$(git -C $d status --porcelain | wc -l) backup=$([ "$b" ] && git log -1 --format=%cd --date=format:%H:%M $b) $([ "$t" = "$(git rev-parse -q --verify $b^{tree})" ] && echo same-as-backup || echo NEWER-THAN-BACKUP) $([ "$b" = "$g" ] && echo on-github || echo NOT-ON-GITHUB)"
  # files left empty by the cut
  git -C $d status --porcelain -uall | cut -c4- | while read -r f; do [ -f "$d/$f" ] && [ ! -s "$d/$f" ] && echo "   EMPTY $w/$f"; done
done
tail -n 2 $W/snapshot.log; df -h / /home "$WORK" | tail -n +2 | awk '{print $6,$4" free"}'
docker ps -a --filter label=com.docker.compose.project=qp --format '{{.Names}} {{.Status}}'; pgrep -af 'snapshot.sh|watchdog.py' ; rm -rf $T
