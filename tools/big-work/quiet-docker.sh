#!/bin/bash
# quiet-docker.sh: a Docker of its own for our tests, in $WORK/quiet. No root, and a network inside of it, so that the network of
# the computer does not change when containers come and go (it did so hundreds of times a minute). Lowest priority. Stays in the
# foreground. Needs rootlesskit, newuidmap and lines for the user in /etc/subuid and /etc/subgid.
# To use it: export DOCKER_HOST=unix://$WORK/quiet/run/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=$WORK/quiet/run/docker.sock
# Images come over without a download: docker save IMAGE | DOCKER_HOST=... docker load
. "$(dirname "$(readlink -f "$0")")/env.sh"
Q=$WORK/quiet; mkdir -p "$Q/run" "$Q/data" "$Q/bin"; chmod 700 "$Q/run"; cd "$Q" || exit 1
cat >bin/dockerd <<'D'
#!/bin/sh
# Ports of its own range: the inner network cannot see which ones the computer uses itself.
echo "12000 19999" > /proc/sys/net/ipv4/ip_local_port_range || exit 1
exec /usr/bin/dockerd "$@"
D
chmod +x bin/dockerd; unset DOCKER_HOST
export XDG_RUNTIME_DIR=$Q/run PATH=$Q/bin:$PATH DOCKERD_ROOTLESS_ROOTLESSKIT_NET=gvisor-tap-vsock DOCKERD_ROOTLESS_ROOTLESSKIT_PORT_DRIVER=builtin DOCKERD_ROOTLESS_ROOTLESSKIT_DETACH_NETNS=false
n=$(nproc --all); [ "$n" -gt 9 ] && pin="taskset -c 0-$((n - 9))"
exec nice -n 19 ionice -c 3 $pin dockerd-rootless.sh --data-root "$Q/data" --exec-opt native.cgroupdriver=cgroupfs
