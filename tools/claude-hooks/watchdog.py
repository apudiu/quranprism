"""Watch running agents. Prints a line only when something needs the orchestrator's attention.
Agents are listed in watched-agents.txt: label, id, mode (readonly | writes). Pass --once for a single pass."""
import os, pathlib, re, subprocess, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from agent_health import digest

REPO = pathlib.Path(os.environ.get("QP_REPO") or pathlib.Path(subprocess.check_output(["git", "-C", str(pathlib.Path(__file__).resolve().parent), "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip()).parent)
WORK = pathlib.Path(os.environ.get("QP_WORK") or REPO.parent/".qp-work")
TOOLS = REPO/"tools/big-work"
CACHE = os.environ.get("QP_GOCACHE", str(WORK/"qp-gocache"))

def transcripts():
    """Where this machine keeps what the agents of the newest session wrote. QP_AGENTS names another place."""
    if os.environ.get("QP_AGENTS"): return pathlib.Path(os.environ["QP_AGENTS"])
    home = pathlib.Path.home()/".claude/projects"/re.sub(r"[^A-Za-z0-9]", "-", str(REPO))
    found = sorted(home.glob("*/subagents"), key=lambda p: p.stat().st_mtime)
    if not found: sys.exit(f"no agents under {home}")
    return found[-1]

TASKS = transcripts()
STALL_S, REPEAT, TOKEN_STEP = 3600, 6, 250_000
seen = {}

def say(key, value, text):
    if seen.get(key) != value:
        seen[key] = value
        if text:
            print(text, flush=True)

LOW = {"/home": 2.0, "/": 3.0, str(WORK): 6.0, "/tmp": 2.5}  # GiB

def free(path):
    st = os.statvfs(path); return st.f_bavail * st.f_frsize / 2**30

def disk():
    """/home filled up on 2026-12-23 and agent logs were lost. The Go build cache is the part that is ours to trim."""
    if free(WORK) < 14:  # the cache is a link to this disk
        for minutes in (240, 150, 100):  # Go refreshes the time of an entry in use once an hour at most
            subprocess.run([sys.executable, "-I", str(TOOLS/"trim_gocache.py"), str(minutes), CACHE], capture_output=True, text=True)
            if free(WORK) >= 14: break
    if free("/home") < 4:
        for minutes in (90, 65):
            subprocess.run([sys.executable, "-I", str(TOOLS/"trim_gocache.py"), str(minutes)], capture_output=True, text=True)
            if free("/home") >= 4: break
    for path, limit in LOW.items():
        left = free(path)
        say(("disk", path), None if left >= limit else int(left * 2), "" if left >= limit else f"DISK LOW: {path} has {left:.1f} GiB left")

def check(verbose=False):
    agents = [l.split() for l in (WORK/"watched-agents.txt").read_text().splitlines() if l.strip()]
    for label, aid, _ in agents:
        path = TASKS/f"agent-{aid}.jsonl"
        if not path.exists():
            say((label, "missing"), 1, f"[{label}] transcript missing"); continue
        d = digest(path)
        if verbose:
            print(f"[{label}] calls={d['calls']} errors={d['errors']} out_tokens={d['out_tokens']} idle={d['idle_s']}s repeat={d['repeat']}", flush=True)
        if d["idle_s"] > STALL_S:
            say((label, "stall"), d["calls"], f"[{label}] STALLED: no activity for {d['idle_s']//60} min after {d['calls']} calls")
        if d["repeat"] >= REPEAT:
            say((label, "loop"), d["repeated"], f"[{label}] POSSIBLE LOOP: same call {d['repeat']}x in last 30: {d['repeated']}")
        step = d["out_tokens"] // TOKEN_STEP
        if step:
            say((label, "tokens"), step, f"[{label}] TOKENS: {d['out_tokens']} output tokens, {d['calls']} calls, {d['errors']} errors")
    log = WORK/"snapshot.log"
    tail = log.read_text().splitlines()[-1:] if log.exists() else []
    if not tail or time.time() - log.stat().st_mtime > 900:
        say("backup", "stale", "BACKUP STOPPED: no snapshot for 15 minutes")
    elif "FAILED" in tail[0]:
        say("backup", tail[0][20:], "BACKUP PROBLEM: " + tail[0])
    else:
        say("backup", None, "")
    guard = WORK/"memguard.log"
    kills = guard.read_text().splitlines() if guard.exists() else []
    say("memory", len(kills), kills[-1] if kills else "")
    if subprocess.run(["pgrep", "-f", "python3 -u .*memguard.py"], capture_output=True).returncode:
        say("guard", "gone", "MEMORY GUARD STOPPED")
    else: say("guard", None, "")
    disk()
    if agents and all(m == "readonly" for *_, m in agents):
        dirty = subprocess.run(["git", "-C", REPO, "status", "--porcelain"], capture_output=True, text=True).stdout.strip()
        if dirty:
            say("dirty", dirty, "REPO CHANGED while only read-only agents run: " + dirty.replace("\n", "; ")[:300])

check(verbose="--once" in sys.argv)
while "--once" not in sys.argv:
    time.sleep(60)
    try:
        check()
    except Exception as e:  # keep watching; report the fault once
        say("fault", str(e), f"watchdog fault: {e}")
