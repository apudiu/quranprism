---
name: ids-compared-as-text
description: One UUID has several spellings that the API accepts, so ids of a request are never compared as text
metadata:
  type: project
---

`format:"uuid"` lets through a UUID without hyphens or in capitals, and PostgreSQL finds the row for each of them. A check such as "is this the caller's own?"
that compares strings passes for another spelling.

Parse both sides to `uuid.UUID` and compare those, or let SQL compare. The same row can also stand twice in one list of ids.
