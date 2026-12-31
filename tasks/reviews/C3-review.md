# C3: review

Slice `6549f5d..d3a1ca7`, reviewed by somebody who did not build it, against a real database, file store and the built program. Faults were put into copies, never into the branch.

**Verdict: merge after 1 to 3 are put right.** Each is small. The rule itself held in everything that was tried.

## Serious

1. **The id of nothing finds the first row there is.** `GET /v1/admin/sources/00000000-0000-0000-0000-000000000000` answers 200 with some other Source; the same for `/translators`, `/editions` and `/permission-records`.
   `known()` (`values.go:89`) makes that id to NULL, and the list query takes NULL for "no filter" (`sources.go:123`, `translators.go:67`, `editions.go:100`, `permissions.go:116`).
   An upload of a letter to that id is taken (201, `documents.go:64`) and lies under a Source that there is not. As a filter (`?source_id=0…`) it shows everything, and `follows_id` of zeros is read as "follows none". Writes to a Source answer 404 as they should.
2. **`qp source:purge` does not look at `CATALOG_MODE`** (`cmd/qp/source.go:44`). With `public` in the environment it purged a Source of a `demo` database. `serve:api`, `serve:worker` and `serve:cron` refuse to start there. `admin:grant`, `seed:run` and `content:ingest` do not look either, but they delete nothing.
3. **A purge whose job is lost says that all is gone, and cannot be done again.** `purged_at` is set in the transaction, and its description says "gone for good" (`sources.go:92`); the files go in a job. With that job given up (River does that after 25 attempts) the file still lay in `private`, `purged_at` was set, and both the look and a second purge answered 409 `source_purged` (`purge.go:122`), so staff can neither see it nor repeat it.
   Let a purge of a purged Source queue the job again, and let the look show what is left.
