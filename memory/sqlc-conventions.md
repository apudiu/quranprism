---
name: sqlc-conventions
description: Types that sqlc infers wrongly or not at all, and the form of overrides that works
metadata:
  type: project
---

- **A parameter's type is taken from the column beside it**, which can be wrong without an error: `CASE WHEN $3 THEN now() ELSE done_at END`
  makes a time of what the code means as a bool. Cast it: `sqlc.arg(done)::BOOLEAN`.
- **An expression has no type of its own.** `SELECT x IS NOT NULL AS v` becomes `interface{}`; write `(x IS NOT NULL)::BOOLEAN AS v`. The same for
  `COALESCE(x::TEXT, '')::TEXT`.
- **A column behind a `LEFT JOIN` can come out as never null** when it has a cast (`u.email::TEXT`). The first row without a match then fails at
  scanning, not at compiling. Use `COALESCE`, as `ListAuditLog` does, and test with a deleted user.
- **A parameter used twice needs a name** (`sqlc.arg`, or `sqlc.narg` for an optional one), or it becomes two fields.
- **Overrides to a pointer** in `sqlc.yaml` need the object form: `go_type: {type: "string", pointer: true}`.
- A recursive query that reads its own columns in the recursive part does not compile. That one may be raw pgx, with the reason beside it.
