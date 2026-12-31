# C5a: report

Branch `work/t-004-reciters`, `work/v1` merged (`8bb4e25`). All nine points of the brief are done: module `recitation`, 22 staff operations, five tables, two jobs.

**Checked**: Go lint, web lint and types, `make drift`, client, unit tests, the integration tests of what was touched (race detector on), the migration up, down and up. 61 faults put in, one at a time: 5 went unnoticed at first, the tests were sharpened, now all are noticed (one of them, more coming out of a zip than it says, is stopped by Go's own zip reader and was replaced). Two and four uploads for one place at once, jobs in the wrong order, the worker failing at five steps, stopped in the middle, a job twice, a file lost, changed or cut in the store, no store.
**Surah 2 as a zip** (286 tones of 25 s, 73 MB): the request takes 0.7 to 1.1 s with 32 MB of memory on top; measuring 17 to 22 s with four jobs at a time, on a busy machine. All 114 Surahs in 35 ms.

**Different from the brief**
- What `catalog` did for staff (writing with audit log, lists, taking and handing out files) moved into `modules/staff`, which both modules use. The API of the catalog stayed the same, byte for byte.
- `reciter_ids` in permission records and `reciter_id` in country blocks are taken and shown by the API. The admin pages do not show them yet.

**Settled** (question: answer, why)
- `same_words`: needs the day and the publisher's own list of versions, since only that shows one we lack. In force is what was released before the day began anywhere on Earth. For a Reciter who reads notes, they count too.
- A listening check: names the fingerprint of the files that were shown, else 409. Nobody confirms files they did not hear.
- A change of what is read: states how many files go, else 409 with the number.
- Current: what arrived last, not what was measured last.
- The same bytes twice: asked when looking, not stored; two Bismillahs are no finding.
- A zip: strict (exact names, no comment, no folder, also none of macOS). A program that is lenient puts a file under the wrong Ayah.
- 5 MB is 5 MiB; the bit rate is the mean of the file, with 1.5 % of room.
- A purge: also takes recordings that another Source made of its Editions, disables those Reciters and withdraws their confirmations. Letters stay, raw takes go.
- Rights: confirmations `source:update`, listening checks `reciter:update`.
- The names of who confirmed or listened: stay when an account is deleted, as the proof itself; the account does not.

**Not checked**: real S3 and R2; real recordings; the whole integration run (the merge). The worker was made to fail at each step by the database and stopped, not killed with a signal; that a killed one's job runs again is tested by `TestAJobOfAKilledWorkerIsRescued`.

**The next ones have to know** (`memory/recitation-rules.md`)
- C5b: set `reading_fixed_at` when the first Surah is published; ways to `demo` and `published` are not there. Join files by range and `text_sha256`, best through `reciter_passages`. A passage of only added words that is not read has no file and counts as missing: decide whether it may be covered by silence or a join.
- **The fingerprints of contracts 4 do not cover notes.** For `reads_notes` a changed note goes unnoticed when a recording moves (C5c). Proposal: a fingerprint of its own with the notes, before the first such Reciter.
- An upload holds the rows of its Sources while its files are stored: other changes to them wait.
- Cloudflare refuses requests above 100 MB on its smaller plans, and the origin lets nobody else in: a zip of Surah 2 needs another way or goes file by file (`docs/RUNNING.md`).
- Admin pages: words for the new entries of the audit log. After the merge: `make migrate` and `make seed`.
