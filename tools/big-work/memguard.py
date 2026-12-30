"""Kills a runaway process of the build work before the machine runs out of memory.
On 2026-12-23 a test in an endless loop took 27 GB and the kernel ended the whole terminal.
Looks only at own processes whose working directory is in the work area. Prints a line per kill."""
import os, pathlib, signal, subprocess, sys, time
REPO = pathlib.Path(os.environ.get("QP_REPO") or pathlib.Path(subprocess.check_output(["git", "-C", str(pathlib.Path(__file__).resolve().parent), "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip()).parent)
WORK = pathlib.Path(os.environ.get("QP_WORK") or REPO.parent/".qp-work")
AREA = str(WORK); UID = os.getuid(); PAGE = os.sysconf("SC_PAGE_SIZE")
ONE = float(os.environ.get("GUARD_ONE_GB", 9)) * 2**30   # most for one process
def low():                                               # least that has to stay available, more while the machine is shared (env.sh)
    try: shared = time.time() < int((WORK/".shared").read_text())
    except (OSError, ValueError): shared = False
    return (5 if shared else 2.5) * 2**30
def available():
    return next(int(l.split()[1]) * 1024 for l in open("/proc/meminfo") if l.startswith("MemAvailable"))
def ours():
    for p in filter(str.isdigit, os.listdir("/proc")):
        try:
            if os.stat(f"/proc/{p}").st_uid != UID or int(p) == os.getpid(): continue
            cwd = os.readlink(f"/proc/{p}/cwd")
            if cwd != AREA and not cwd.startswith(AREA + "/"): continue
            rss = int(open(f"/proc/{p}/statm").read().split()[1]) * PAGE
            yield rss, int(p), cwd, open(f"/proc/{p}/cmdline").read().replace("\0", " ")[:160]
        except (OSError, IndexError): pass
def pass_():
    found = sorted(ours(), reverse=True)
    if not found: return
    rss, pid, cwd, cmd = found[0]; free = available()
    if rss > ONE or (free < low() and rss > 2**30):
        try: os.kill(pid, signal.SIGKILL)
        except OSError: return
        print(f"MEMORY: killed {pid} with {rss/2**30:.1f} GB ({free/2**30:.1f} GB were free) in {cwd[len(AREA):] or '/'}: {cmd}", flush=True)
while True:
    pass_()
    if "--once" in sys.argv: break
    time.sleep(1)
