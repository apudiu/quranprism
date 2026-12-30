---
name: postgres-18-volume
description: The image of PostgreSQL 18 wants its volume one folder higher than before
metadata:
  type: reference
---

From 18 on, the official image keeps its data in `/var/lib/postgresql/<major>/`. The volume is mounted at `/var/lib/postgresql`. With the old
`/var/lib/postgresql/data` the container stops at its first start. The same holds for anything that restores or upgrades a database in a container.
