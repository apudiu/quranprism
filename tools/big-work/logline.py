"""Append one dated entry to the log of the work. usage: QP_LOG=tasks/T-NNN-name.md logline.py "text" """
import datetime, os, pathlib, subprocess, sys
REPO = pathlib.Path(os.environ.get("QP_REPO") or pathlib.Path(subprocess.check_output(["git", "-C", str(pathlib.Path(__file__).resolve().parent), "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip()).parent)
WORK = pathlib.Path(os.environ.get("QP_WORK") or REPO.parent/".qp-work")
l = REPO/os.environ["QP_LOG"]; s = l.read_text(); m = "\n## Decisions (task-local)"; assert s.count(m) == 1
l.write_text(s.replace(m, f"- {datetime.datetime.now():%F %H:%M} {sys.argv[1]}\n" + m))
