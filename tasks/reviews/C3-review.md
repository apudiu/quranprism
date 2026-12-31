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

## Middle

4. **A narrower record that follows hides the end of the older one** (`create_catalog.sql:312`). A record for `text_display` and `storage` ends in 10 days. Once a record for `storage` in France alone follows it from day 11, the list and the daily notice say that nothing ends, though from day 11 the text may not be shown any more. `days_left` should be null only if the newer one allows at least as much (uses, scope, countries).
5. **The purge on the command line tells no owner of a playlist, also later**: `cmd/qp/source.go:68` hands over `NoPlaylists{}` itself, so what U4 puts into the module will not reach it. Contracts 3 wants the owners told.
6. **`migrate:up` applies all migrations before it looks at the mode** (`cmd/qp/migrate.go`). With `Demo` as the mode it migrated an empty database and then refused, which left one without a mode; nothing starts on that, so no harm yet. The next migration would be applied to a database of the other mode before the refusal (from reading, not tried).

## Small

- 500 instead of 422: `?search=%ff`, `?language=%ff` (no UTF-8), and `?offset=2147483648`; `offset=4294967296` shows the first page (`int32()` of the offset; the audit log casts in the same way).
- A reason or a credit of one zero-width space is taken, so an approval can have a reason that nobody sees.
- `document_name` keeps line breaks, control characters and marks of direction: `letter<U+202E>fdp.exe` is stored as it is.
- `sources.url` takes `https://?` and `https://"><script>`; listeners get it as a link. Parse it.
- A PNG that is only its header is taken as "a whole" picture (`documents.go:135`). Half a PDF is refused.
- Letters come with their right type but without `Content-Disposition` or `nosniff`. A mail with a script came as `message/rfc822`, HTML in a PDF as `application/pdf`.
- `ListUnknownCountries` in `catalog.sql` is used by nobody.

## Seen to be right

- **The rule**: my own version, written from contracts 1 and `sources.md`, against the database: 48,000 random questions, 1,495 of them covered, no difference (several records, scopes, following and withdrawn ones, days around the edges, unknown and wrongly written countries, no records). `catalog_today()` is the day of UTC in five time zones of the session.
- **Speed**: 200 Sources, 5,000 records, 2,000 Reciters: a view with three uses answers for all in 63 ms and for one in 0.6 ms, with the index on the Source in each part; `use_covered` for all 2,000 takes 90 to 128 ms.
- **Rights**: 37 operations without sign-in (401), as a member (403), and with each of the 13 rights alone: only what belongs to the right. A letter is refused at once after the right was taken away. A signed address that was changed (time, key, type, PUT) is 403. Ids of another kind are 404 or 422.
- **At once**, 15 rounds: approve and withdraw, two withdrawals, the same slug, publish and withdraw the permission, and a purge beside seven other writes. No open Edition and no permission in force was left on a purged Source, and there was one audit row for each purge.
- **Purging**: 600 files in both buckets, the worker cut off after about 60, then three jobs at once: all gone, a folder beside it untouched. Without the store the look is 503, the purge is taken and its job tried again. A wrong slug does nothing.
- **Mode**: two `migrate:up` at once with different modes on an empty database: one wins, the other fails. A database without tables or without a mode starts nothing.
- **Migration**: down and up with rows in the tables, with a user and the Arabic text, which stayed. A dump of the database, read into an empty one, gives the right answers for an open and a blocked country. Deleting the user who wrote a record empties the name and nothing else.
- **Audit log**: no address or token in it. `openapi.json` agrees with what the operations took and refused in some 60 bodies.

## Faults

66 put in one at a time, 59 noticed, among them all 18 in the rule, all of rights, publishing and what a purge takes from others. Two of the other seven change nothing, since something else holds too (the lock on an Edition, the slug compared by the command line). **Five are real gaps in the tests**:

- `source:purge` that deletes without `--confirm`;
- the file job of a Source that was not purged;
- `migrate:up` that does not write the mode;
- a Translator that is not locked while it is changed;
- a letter that is a text with only a `From` or only a `Date`.

## Not checked

Real S3 and R2, the images, the CI, lint and `make drift`; an address of a letter after its five minutes (its time is part of the signature); River's own 25 attempts (the job was marked as given up by hand); the daily notice across a real midnight.
