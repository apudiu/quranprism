#!/usr/bin/env bash
# Tests on-stack.sh against a stand-in for docker: no stack, no Docker needed.
set -euo pipefail

work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
mkdir -p "$work/bin" "$work/mine/tools" "$work/other"
cp "$(dirname "${BASH_SOURCE[0]}")/on-stack.sh" "$work/mine/tools/"
ln -s "$work/mine" "$work/link"
export FAKE=$work/docker
mkdir "$FAKE"

# containers: id service running|stopped folder address
# volumes: one name a line; owner: the folder the record names, when there is one
cat >"$work/bin/docker" <<'FAKE_DOCKER'
#!/usr/bin/env bash
if [[ $1 == compose ]]; then shift 3; set -- compose "$@"; fi
case "$*" in
"compose config") echo "name: qp" ;;
"compose config --environment") printf 'POSTGRES_PORT=1\nJWT_SECRETS=from .env\nOTHER=x\n' ;;
"compose ps --quiet "*) awk -v s="$4" '$2 == s && $3 == "running" { print $1 }' "$FAKE/containers" ;;
"context inspect"*) cat "$FAKE/endpoint" ;;
"ps --all"*) awk '{ print $1 }' "$FAKE/containers" ;;
"container inspect"*) awk -v id="$5" '$1 == id { print $4 }' "$FAKE/containers" ;;
"port "*) awk -v id="$2" '$1 == id && $5 != "" { print $5; f = 1 } END { exit !f }' "$FAKE/containers" ;;
"volume ls --quiet --filter label="*) cat "$FAKE/volumes" ;;
"volume ls --quiet --filter name="*) [[ ! -f $FAKE/owner ]] || echo qp_checkout ;;
"volume inspect"*) cat "$FAKE/owner" 2>/dev/null ;;
"volume rm qp_checkout") rm "$FAKE/owner" ;;
"volume create"*) echo "${4#*=}" >"$FAKE/owner" ;;
*) echo "unexpected: docker $*" >&2; exit 64 ;;
esac
FAKE_DOCKER
chmod +x "$work/bin/docker"
export PATH=$work/bin:$PATH

failed=0
# stack [container line]...: what Docker has. Volumes and an owner are set after it.
stack() {
	rm -f "$FAKE/owner"
	: >"$FAKE/volumes"
	echo unix:///var/run/docker.sock >"$FAKE/endpoint"
	printf '%s\n' "$@" >"$FAKE/containers"
}
fail() {
	echo "FAIL: $name: $1" >&2
	failed=1
}
run() { out=$("$work/mine/tools/on-stack.sh" "$@" 2>&1) && status=0 || status=$?; }
# refuses "name" "part of the message" args...: and never runs the command
refuses() {
	name=$1
	local want=$2
	shift 2
	run "$@"
	[[ $status -ne 0 && $out == *"$want"* && $out != *RAN* ]] || fail "status $status, said: $out"
}
allows() {
	name=$1
	local want=$2
	shift 2
	run "$@"
	[[ $status -eq 0 && $out == *"$want"* ]] || fail "status $status, said: $out"
}
owned() { echo "$1" >"$FAKE/owner"; }
is_owner() { [[ $(cat "$FAKE/owner" 2>/dev/null) == "$1" ]] || fail "owner is $(cat "$FAKE/owner" 2>&1)"; }

mine=$work/mine other=$work/other
# shellcheck disable=SC2016 # expanded by the command that is run
ask=(sh -c 'echo "RAN $DATABASE_URL ${REDIS_URL:-no redis} $JWT_SECRETS ${OTHER:-}"')
touch "$mine/.env"

for case in "0.0.0.0:5433 127.0.0.1:5433" "[::]:5433 127.0.0.1:5433" "127.0.0.2:25499 127.0.0.2:25499" "[::1]:5433 [::1]:5433"; do
	stack "p1 postgres running $mine ${case% *}" && owned "$mine"
	JWT_SECRETS=shell allows "published on ${case% *}" "RAN postgres://qp:qp_dev@${case#* }/qp" postgres "${ask[@]}"
done

stack "p1 postgres running $mine 0.0.0.0:5433" && owned "$mine"
export DATABASE_URL=postgres://elsewhere REDIS_URL=redis://elsewhere PGHOST=elsewhere
allows "addresses from the shell are not used" "@127.0.0.1:5433/qp?sslmode=disable no redis" postgres "${ask[@]}"
echo "JWT_SECRETS='from .env'" >"$mine/.env"
allows "only what .env sets is taken from it" "from .env " postgres "${ask[@]}"
[[ $out != *" x" ]] || fail "took OTHER: $out"
mkdir -p "$mine/apps/api" && echo "OTHER=of-the-api" >"$mine/apps/api/.env.dev"
allows "the settings of the API come from its file" "from .env of-the-api" postgres "${ask[@]}"
rm "$mine/apps/api/.env.dev"
stack "s1 s3 running $mine 0.0.0.0:28333" && owned "$mine"
# shellcheck disable=SC2016
allows "the file store" "RAN http://127.0.0.1:28333 http://127.0.0.1:28333/qp-public no database" s3 sh -c 'echo "RAN $S3_ENDPOINT $S3_PUBLIC_URL ${DATABASE_URL:-no database}"'
stack "p1 postgres running $mine 0.0.0.0:5433" && owned "$mine"
S3_ENDPOINT=http://elsewhere allows "no file store unless it is asked for" "RAN none" postgres sh -c 'echo "RAN ${S3_ENDPOINT:-none}"'
owned "$work/link"
allows "a link to the checkout is the checkout" RAN postgres "${ask[@]}"

refuses "a service that is not running" "redis is not running" "postgres redis" "${ask[@]}"
stack "p1 postgres stopped $mine 0.0.0.0:5433" && owned "$mine"
refuses "a stopped service" "postgres is not running" postgres "${ask[@]}"
stack "p1 postgres running $mine" && owned "$mine"
refuses "no published port" "publishes no port" postgres "${ask[@]}"
stack "p1 postgres running $mine 0.0.0.0:0" && owned "$mine"
refuses "port 0" "publishes no port" postgres "${ask[@]}"
stack "p1 postgres running $mine 0.0.0.0:5433" && owned "$mine" && echo ssh://far >"$FAKE/endpoint"
refuses "Docker on another machine" "elsewhere, at ssh://far" postgres "${ask[@]}"
stack "p1 postgres running $other 0.0.0.0:5433" && owned "$mine"
refuses "another checkout's container" "belongs to the checkout in $other" postgres "${ask[@]}"
stack "p1 postgres running $mine 0.0.0.0:5433" && owned "$other"
refuses "another checkout's data in our container" "belongs to the checkout in $other" postgres "${ask[@]}"
stack "p1 postgres running $mine 0.0.0.0:5433"
refuses "data nobody claimed" "Run: make up" postgres "${ask[@]}"

stack
allows "claims a new stack" "" --claim
is_owner "$mine"
stack "p1 postgres stopped $other"
refuses "claiming with another's stopped container" "belongs to the checkout in $other" --claim
stack && echo qp_pgdata >"$FAKE/volumes" && owned "$other"
refuses "claiming another's volume" "belongs to the checkout in $other" --claim
is_owner "$other"
stack && echo qp_pgdata >"$FAKE/volumes"
refuses "claiming a volume of nobody" "another folder" --claim
allows "adopting it" "" --adopt
is_owner "$mine"
allows "claiming what is adopted" "" --claim
stack "p1 postgres running $mine 0.0.0.0:5433" && echo qp_pgdata >"$FAKE/volumes"
allows "claiming a stack from before there was a record" "" --claim
is_owner "$mine"
stack && owned "$other"
allows "claiming a name whose data is gone" "" --claim
is_owner "$mine"

[[ $failed -eq 0 ]] && echo "on-stack.sh: ok"
exit "$failed"
