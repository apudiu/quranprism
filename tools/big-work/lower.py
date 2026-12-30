#!/usr/bin/env python3
"""While the machine is shared (env.sh): whatever runs in the work area gets the lowest priority for processor and disk and
leaves eight processor threads alone, also what was started without heavy.sh or before the sharing began. The work area is
the measure, so nobody else's programs are touched. The containers of our tests are the work of pin-containers.sh."""
import ctypes, os, subprocess, time
from pathlib import Path
WORK = Path(os.environ.get("QP_WORK") or Path(subprocess.check_output(
    ["git", "-C", str(Path(__file__).resolve().parent), "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip()).parent.parent / ".qp-work")
OURS = set(range(max(1, os.cpu_count() - 8)))
libc = ctypes.CDLL(None, use_errno=True)
IOPRIO_SET, IDLE = {"x86_64": 251, "aarch64": 30}.get(os.uname().machine), 3 << 13

def shared():
    try: return time.time() < int((WORK / ".shared").read_text())
    except (OSError, ValueError): return False

def lower(pid):
    try:
        if not (os.readlink(f"/proc/{pid}/cwd") + "/").startswith(f"{WORK}/"): return
        for tid in os.listdir(f"/proc/{pid}/task"):
            t = int(tid)
            if os.getpriority(os.PRIO_PROCESS, t) < 19: os.setpriority(os.PRIO_PROCESS, t, 19)
            if not os.sched_getaffinity(t) <= OURS: os.sched_setaffinity(t, OURS)
            if IOPRIO_SET: libc.syscall(IOPRIO_SET, 1, t, IDLE)
    except OSError: pass  # it has ended, or it is not ours

while shared():
    for pid in filter(str.isdigit, os.listdir("/proc")): lower(pid)
    time.sleep(5)
