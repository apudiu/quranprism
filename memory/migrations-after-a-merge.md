---
name: migrations-after-a-merge
description: goose refuses a migration that is older than the newest one a database has, so a branch renames its own when it merges second
metadata:
  type: project
---

Two branches with new migrations merge without a conflict, because the file names differ. A database that already ran the later one then
stops with `found N missing migrations before current version`. We do not switch that check off: applied out of order, they give a
schema that nobody tested.

The branch that merges second gives its files a new time stamp, above the highest one, in the merge or right after it. That is allowed only while
no shared database has run them. An applied migration is never renamed or edited.
