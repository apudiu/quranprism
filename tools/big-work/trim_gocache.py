"""Remove Go build cache entries that no build has used for N minutes, at least 90. Go rebuilds them on demand.

Go notes a use only when the last note is an hour old, and a full run needs up to half an hour: with less than 90 a
running build loses files it still needs ("could not import ... no such file")."""
import os, re, sys, time, pathlib, shutil
if float(sys.argv[1]) < 90: sys.exit("not below 90 minutes: a running build may need the files")
C = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else pathlib.Path.home()/".cache/go-build"); assert C.name in ("go-build", "qp-gocache"); limit = time.time() - 60*float(sys.argv[1]); freed = n = 0
entry = re.compile(r"[0-9a-f]{64}-[ad]$")
for d in C.iterdir():
    if not re.fullmatch(r"[0-9a-f]{2}", d.name) or not d.is_dir(): continue
    for e in os.scandir(d):
        if not entry.search(e.name) or e.is_symlink(): continue
        try:
            files = [e.path] if e.is_file() else [str(p) for p in pathlib.Path(e.path).rglob("*") if p.is_file()]
            st = [os.stat(f) for f in files]
            if max([s.st_mtime for s in st] + [e.stat().st_mtime]) > limit: continue
            size = sum(s.st_size for s in st)
            shutil.rmtree(e.path) if e.is_dir() else os.unlink(e.path)
            freed += size; n += 1
        except FileNotFoundError: pass
print(f"removed {n} entries, {freed/2**30:.2f} GiB")
