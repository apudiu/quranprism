#!/usr/bin/env bash
# Runs a command on the host against this checkout's compose stack, or refuses.
#
#   tools/on-stack.sh "postgres redis" go -C apps/api run ./cmd/qp serve:api
#   tools/on-stack.sh --claim   # before starting the stack: it is nobody else's
#   tools/on-stack.sh --adopt   # the stack is this checkout's, whatever Docker says
#
# The first argument names the services the command needs. Go does not read .env
# and defaults to localhost:5432 and so on, where on some machines another
# project's database listens, and `make fresh` wipes what it is pointed at. So
# every address is the one Docker reports for this checkout's own container.
#
# Compose knows a stack by its name alone, so two checkouts with one name share
# containers and data. Containers say which folder they were started from; volumes
# do not, so a small volume beside them, <name>_checkout, records it.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
OWNER=quranprism.checkout
WORKDIR=com.docker.compose.project.working_dir

die() {
	echo "$*" >&2
	exit 1
}

compose() { docker compose --project-directory "$root" "$@"; }

project=$(compose config | sed -n 's/^name: *//p' | tr -d '"')
[[ -n $project ]] || die "docker compose does not say what this stack is called."
record=${project}_checkout

label() { docker "$1" inspect -f "{{index $2 \"$3\"}}" "$4" 2>/dev/null || true; }
recorded() { label volume .Labels "$OWNER" "$record"; }

taken() {
	die "The stack \"$project\" belongs to the checkout in ${1:-another folder}.
Give this one its own COMPOSE_PROJECT_NAME and ports in .env, then: make up
If it is this checkout's, moved or from before this was recorded:
  docker compose down && tools/on-stack.sh --adopt"
}

# Containers too that are stopped, or left by a run.
containers=$(docker ps --all --quiet --filter "label=com.docker.compose.project=$project")

adopt() {
	[[ -z $(docker volume ls --quiet --filter "name=^$record\$") ]] || docker volume rm "$record" >/dev/null
	docker volume create --label "$OWNER=$root" "$record" >/dev/null
}

if [[ ${1:-} == --adopt ]]; then
	adopt
	exit
fi

for id in $containers; do
	from=$(label container .Config.Labels "$WORKDIR" "$id")
	[[ $from -ef $root ]] || taken "$from"
done

owner=$(recorded)
if [[ ${1:-} == --claim ]]; then
	[[ $owner -ef $root ]] && exit
	volumes=$(docker volume ls --quiet --filter "label=com.docker.compose.project=$project")
	# With no data there is nothing to lose, and containers of our own vouch for
	# data that has no record yet.
	[[ -z $volumes || (-z $owner && -n $containers) ]] || taken "$owner"
	adopt
	exit
fi

needed=$1
shift

if [[ -n $needed ]]; then
	# A stack on another machine reports ports that are not on this one.
	endpoint=$(docker context inspect -f '{{.Endpoints.docker.Host}}')
	[[ $endpoint == unix://* || $endpoint == npipe://* ]] || die "Docker runs elsewhere, at $endpoint."
	[[ -z $containers || $owner -ef $root ]] || {
		[[ -z $owner ]] || taken "$owner"
		die "Nothing says yet that the stack \"$project\" is this checkout's. Run: make up"
	}
fi

# What the API needs besides addresses: the same file that its container gets.
if [[ -f $root/apps/api/.env.dev ]]; then
	set -a
	# shellcheck source=/dev/null
	. "$root/apps/api/.env.dev"
	set +a
fi

# What .env sets, as compose reads it: a shell would read some values differently.
if [[ -f $root/.env ]]; then
	while IFS='=' read -r key value; do
		if grep -qE "^[[:space:]]*(export[[:space:]]+)?$key[[:space:]]*=" "$root/.env"; then
			export "$key=$value"
		fi
	done < <(compose config --environment)
fi

# address service port: where the host reaches it, as host:port.
address() {
	local id at
	id=$(compose ps --quiet "$1")
	[[ -n $id ]] || die "$1 is not running. Start it with: make up"
	at=$(docker port "$id" "$2/tcp" 2>/dev/null | head -n 1)
	case $at in
	*:0 | "") die "$1 publishes no port on this machine, so nothing here can reach it." ;;
	0.0.0.0:* | '[::]:'*) at=127.0.0.1:${at##*:} ;;
	esac
	echo "$at"
}

unset DATABASE_URL REDIS_URL NATS_URL SMTP_HOST SMTP_PORT S3_ENDPOINT S3_BROWSER_ENDPOINT S3_PUBLIC_URL
for service in $needed; do
	case $service in
	postgres)
		at=$(address postgres 5432)
		export DATABASE_URL="postgres://${POSTGRES_USER:-qp}:${POSTGRES_PASSWORD:-qp_dev}@$at/${POSTGRES_DB:-qp}?sslmode=disable"
		;;
	redis)
		at=$(address redis 6379)
		export REDIS_URL="redis://$at/0"
		;;
	nats)
		at=$(address nats 4222)
		export NATS_URL="nats://$at"
		;;
	mailpit)
		at=$(address mailpit 1025)
		export SMTP_HOST="${at%:*}" SMTP_PORT="${at##*:}"
		;;
	s3)
		at=$(address s3 8333)
		export S3_ENDPOINT="http://$at" S3_BROWSER_ENDPOINT="http://$at" S3_PUBLIC_URL="http://$at/${S3_PUBLIC_BUCKET:-qp-public}"
		;;
	*) die "on-stack.sh knows no service \"$service\"" ;;
	esac
done
export PORT="${API_PORT:-3000}"
export APP_BASE_URL="http://localhost:${WEB_PORT:-3002}"
export CORS_ORIGINS="http://localhost:${ADMIN_PORT:-3001}"
export API_PROXY_TARGET="http://localhost:${API_PORT:-3000}"
exec "$@"
