"""Remove Go build folders in /tmp that a killed test run left behind. /tmp is memory here, and 100 of them are 6 GB.

A folder stays while a process names it, and while it is younger than the oldest Go process, with 15 minutes to spare."""
import glob, os, re, shutil, subprocess, time
ps = subprocess.run(["ps", "-eo", "etimes=,comm=,args="], capture_output=True, text=True, check=True).stdout
used = set(re.findall(r"/tmp/go-build\d+", ps)); oldest = 0
for line in ps.splitlines():
    age, comm = line.split(None, 2)[:2]
    if comm in ("go", "golangci-lint", "compile", "link"): oldest = max(oldest, int(age))
freed = n = 0
for d in glob.glob("/tmp/go-build*"):
    try:
        if os.stat(d).st_uid != os.getuid() or d in used: continue
        if time.time() - max([os.stat(d).st_mtime] + [e.stat().st_mtime for e in os.scandir(d)]) < oldest + 900: continue
        freed += sum(os.lstat(os.path.join(r, f)).st_size for r, _, fs in os.walk(d) for f in fs)
        shutil.rmtree(d, ignore_errors=True); n += 1
    except FileNotFoundError: pass
if n: print(f"{time.strftime('%F %T')} /tmp: removed {n} build folders, {freed/2**30:.2f} GiB")
