"""Bounded health digest of agent transcripts: counts and short command heads only."""
import collections, json, os, sys, time

def digest(path, recent=30):
    calls, results, errors, kinds = [], 0, 0, collections.Counter()
    per_reply = {}  # a reply is written once per tool call it holds; count it once
    with open(path, errors="replace") as f:
        for line in f:
            try:
                rec = json.loads(line)
            except ValueError:
                continue
            kinds[str(rec.get("type"))] += 1
            msg = rec.get("message") if isinstance(rec.get("message"), dict) else {}
            n = (msg.get("usage") or {}).get("output_tokens", 0) or 0
            per_reply[msg.get("id")] = max(n, per_reply.get(msg.get("id"), 0))
            content = msg.get("content")
            for b in content if isinstance(content, list) else []:
                if not isinstance(b, dict):
                    continue
                if b.get("type") == "tool_use":
                    calls.append(f"{b.get('name')}:{json.dumps(b.get('input'), sort_keys=True)}")
                elif b.get("type") == "tool_result":
                    results += 1
                    errors += bool(b.get("is_error"))
    out_tokens = sum(per_reply.values())
    window = calls[-recent:]
    top = collections.Counter(window).most_common(1)
    return dict(calls=len(calls), results=results, errors=errors, out_tokens=out_tokens,
                idle_s=int(time.time() - os.stat(path).st_mtime),
                repeat=top[0][1] if top else 0, repeated=top[0][0][:110] if top else "",
                last=[c[:130] for c in calls[-4:]], kinds=dict(kinds))

if __name__ == "__main__":
    for arg in sys.argv[1:]:
        label, path = arg.split("=", 1)
        d = digest(path)
        print(f"[{label}] calls={d['calls']} errors={d['errors']} out_tokens={d['out_tokens']} idle={d['idle_s']}s max_repeat_in_last_30={d['repeat']}")
        print("   kinds:", d["kinds"])
        for c in d["last"]:
            print("   -", c)
