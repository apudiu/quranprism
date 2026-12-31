#!/bin/bash
# usage: cleanup.sh [BRANCH...] [COMPOSE_PROJECT...]   Run right after a merge (W11), e.g. cleanup.sh work/t-004-web work/t-004-web-review qp-web
# Removes what finished work left: the worktree and the branch, the containers, volumes, networks and images of its stacks, backups
# of worktrees that are gone, and build cache nobody used for 90 minutes. Only things of this work, and only what is in the trunk:
# a branch that is not merged, and a worktree with uncommitted files, stay and are named. Ends with 1 if something stayed.
. "$(dirname "$(readlink -f "$0")")/env.sh"
[ -n "$TRUNK" ] || { echo "REFUSED: QP_TRUNK does not name the branch of the work"; exit 1; }
cd "$REPO" || exit 1
left=0; keep() { echo "KEPT $*"; left=1; }
merged() { git merge-base --is-ancestor "$1" "$TRUNK"; }
for a in "$@"; do
  case $a in
  "$TRUNK"|dev|main) keep "$a: never removed here";;
  work/*)
    git rev-parse -q --verify "refs/heads/$a" >/dev/null || { echo "no branch $a"; continue; }
    merged "$a" || { keep "$a: not merged into $TRUNK"; continue; }
    w=$(git worktree list --porcelain | awk -v b="branch refs/heads/$a" '/^worktree /{w=substr($0,10)} $0==b{print w}')
    if [ -n "$w" ]; then
      [[ $w == "$WORK"/* ]] || { keep "$a: checked out in $w"; continue; }
      # Without --force git refuses when a file is changed or new. Ignored files (.env, node_modules) go with it.
      git worktree remove "$w" || { keep "$w"; continue; }
      echo "removed worktree $(basename "$w")"
    fi
    git update-ref -d "refs/heads/$a" && echo "removed branch $a";;
  qp-*)
    f="label=com.docker.compose.project=$a"
    out=$(docker ps -a --filter "$f" --format '{{.Label "com.docker.compose.project.working_dir"}}' | grep -v "^$WORK/" | head -1)
    [ -z "$out" ] || { keep "$a: its stack runs from $out"; continue; }
    docker ps -aq --filter "$f" | xargs -r docker rm -fv >/dev/null || keep "containers of $a"
    docker volume ls -q --filter "$f" | xargs -r docker volume rm >/dev/null || keep "volumes of $a"
    docker network ls -q --filter "$f" | xargs -r docker network rm >/dev/null || keep "networks of $a"
    docker images -q --filter "$f" | sort -u | xargs -r docker rmi -f >/dev/null || keep "images of $a"
    echo "removed stack $a";;
  *) keep "$a: neither work/... nor qp-...";;
  esac
done
# A backup goes when its worktree is gone and the history of the trunk has every version of every file in it.
have=$(mktemp "$WORK/.have.XXXXXX"); trap 'rm -f "$have"' EXIT
for r in $(git for-each-ref --format='%(refname:lstrip=2)' 'refs/wip/wt-*'); do
  [ ! -e "$WORK/$r" ] || continue
  [ -s "$have" ] || git rev-list --objects "$TRUNK" | cut -d' ' -f1 | sort >"$have"
  n=$(git ls-tree -r "refs/wip/$r" | awk '{print $3}' | sort -u | comm -23 - "$have" | wc -l)
  if [ "$n" = 0 ]; then git update-ref -d "refs/wip/$r" && git push -q origin ":refs/heads/wip/$r" && echo "removed backup $r"
  else echo "backup $r stays: $n files in it are not in $TRUNK"; fi
done
[ ! -d "$GOCACHE" ] || python3 "$HERE/trim_gocache.py" 90 "$GOCACHE"
df -h --output=target,avail,pcent / "$WORK"
exit $left
