#!/usr/bin/env python3
"""The owner's own programs come first (W12). Runs in the background as long as the work goes on, beside snapshot.sh.
Always: whatever runs in the work area, and what it starts, gets the lowest priority for processor and disk, also what was
started without heavy.sh. While the owner uses the machine (`date -d '+6 hours' +%s > $WORK/.shared`, until then or until the
file is gone) it also keeps to the slow cores, or to those in $WORK/.shared-cores, and so do the containers of
our tests: neither priority nor affinity reaches those from outside. The work area is the measure, and for containers a
SeaweedFS among those of one test program, or a stack called qp-*, so nobody else's programs are touched."""
import ctypes, os, subprocess, time
from pathlib import Path
WORK = Path(os.environ.get("QP_WORK") or Path(subprocess.check_output(
    ["git", "-C", str(Path(__file__).resolve().parent), "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip()).parent.parent / ".qp-work")
ALL = set(range(os.cpu_count()))
def cores(text):
    return {n for part in text.split(",") if part for a, _, b in [part.partition("-")] for n in range(int(a), int(b or a) + 1)}
def left():
    """The cores for us while the owner uses the machine: as they said in .shared-cores ("8-19"), or else the slow ones."""
    for f in (WORK / ".shared-cores", Path("/sys/devices/cpu_atom/cpus")):
        try:
            if found := cores(f.read_text().strip()) & ALL: return found
        except (OSError, ValueError): pass
    return set(range(max(1, len(ALL) - 8)))
libc = ctypes.CDLL(None, use_errno=True)
IOPRIO_SET, IDLE = {"x86_64": 251, "aarch64": 30}.get(os.uname().machine), 3 << 13

def shared():
    try: return time.time() < int((WORK / ".shared").read_text())
    except (OSError, ValueError): return False

def ours():
    """What has its folder in the work area, and all that came out of it: a compiler works elsewhere."""
    parent, found = {}, set()
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            parent[pid] = Path(f"/proc/{pid}/stat").read_text().rpartition(")")[2].split()[1]
            if (os.readlink(f"/proc/{pid}/cwd") + "/").startswith(f"{WORK}/"): found.add(pid)
        except OSError: pass  # it has ended, or it is somebody else's
    while more := {p for p, up in parent.items() if up in found and p not in found}: found |= more
    return found

def lower(pid, on):
    try:
        for tid in map(int, os.listdir(f"/proc/{pid}/task")):
            if os.getpriority(os.PRIO_PROCESS, tid) < 19: os.setpriority(os.PRIO_PROCESS, tid, 19)
            if os.sched_getaffinity(tid) != on: os.sched_setaffinity(tid, on)
            if IOPRIO_SET: libc.syscall(IOPRIO_SET, 1, tid, IDLE)
    except OSError: pass

def docker(*args):
    return subprocess.run(["docker", *args], capture_output=True, text=True).stdout

def containers():
    rows = [r.split("\t") for r in docker("ps", "--format", '{{.ID}}\t{{.Image}}\t{{.Label "org.testcontainers.sessionId"}}\t{{.Label "com.docker.compose.project"}}').splitlines()]
    tests = {r[2] for r in rows if r[1].startswith("chrislusf/seaweedfs") and r[2]}
    return {r[0] for r in rows if r[2] in tests or r[3].startswith("qp-")}

done, turn = {}, 0
while True:
    on = left() if shared() else ALL
    for pid in ours(): lower(pid, on)
    if turn % 2 == 0:
        for c in containers():
            if done.get(c) != on:
                docker("update", "--cpu-shares", "2", "--cpuset-cpus", ",".join(map(str, sorted(on))), c)
                done[c] = on
    turn += 1
    time.sleep(2)
