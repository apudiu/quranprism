"""Keep the last report each finished agent handed back (or its longest, for a name ending in -longest), so a compaction or reboot cannot lose it."""
import json, os, pathlib, re, subprocess, sys
REPO = pathlib.Path(os.environ.get("QP_REPO") or pathlib.Path(subprocess.check_output(["git", "-C", str(pathlib.Path(__file__).resolve().parent), "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip()).parent)
WORK = pathlib.Path(os.environ.get("QP_WORK") or REPO.parent/".qp-work")

def transcripts():
    """Where this machine keeps what the agents of the newest session wrote. QP_AGENTS names another place."""
    if os.environ.get("QP_AGENTS"): return pathlib.Path(os.environ["QP_AGENTS"])
    home = pathlib.Path.home()/".claude/projects"/re.sub(r"[^A-Za-z0-9]", "-", str(REPO))
    found = sorted(home.glob("*/subagents"), key=lambda p: p.stat().st_mtime)
    if not found: sys.exit(f"no agents under {home}")
    return found[-1]

T = transcripts()
out = REPO/"tasks/reviews"; out.mkdir(parents=True, exist_ok=True)
def clean(text):
    """Without the paths of this machine: the reports are read on others too."""
    text = text.replace(str(WORK), ".qp-work").replace(str(REPO), ".")
    return re.sub(r"/tmp/[A-Za-z0-9_./-]*scratchpad", "scratch", text).replace(str(pathlib.Path.home()), "~")
for pair in sys.argv[1:]:
    name, aid = pair.split("=")
    best = ""
    for line in (T/f"agent-{aid}.jsonl").read_text().splitlines():
        try: c = (json.loads(line).get("message") or {}).get("content")
        except ValueError: continue
        for b in c if isinstance(c, list) else []:
            if b.get("type") == "tool_use" and ("andback" in b.get("name", "") or b.get("name") == "SendMessage"):
                for v in b["input"].values():
                    if isinstance(v, str) and len(v) > 400 and (not name.endswith('-longest') or len(v) > len(best)): best = v
    if best: (out/f"{name}.md").write_text(clean(best) + "\n")
    print(name, len(best))
