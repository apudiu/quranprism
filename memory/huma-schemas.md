---
name: huma-schemas
description: Two traps of Huma: schemas are named after the Go type without its package, and parameters in unexported embedded structs are ignored
metadata:
  type: project
---

**Names are global.** A schema gets the name of its Go type, whatever the package. Two modules that each have a `CreateRequest` compile and pass
their own tests, and then the program stops at start with `duplicate name`. Name types after the thing: `CreateGroupRequest`. The name also
becomes the type in the TypeScript client, so a plain `Entry` says nothing there. `internal/app/openapi_test.go` builds all modules together without a database.

**Parameters in an embedded struct count only if its type is exported.** With `struct { idInput; Body X }` the id is neither read nor documented, and there is no error:
the handler sees the zero value. `IDInput` and `pagination.Query` are exported for this reason alone.
