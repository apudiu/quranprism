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
- C5c: the fingerprint of a Reciter who reads notes covers them (S87, below). When it says what a new text changes for such a Reciter, it has to look at notes too.
- An upload holds the rows of its Sources while its files are stored: other changes to them wait.
- Cloudflare refuses requests above 100 MB on its smaller plans, and the origin lets nobody else in: a zip of Surah 2 needs another way or goes file by file (`docs/RUNNING.md`).
- Admin pages: words for the new entries of the audit log. After the merge: `make migrate` and `make seed`.

## After the review

Findings 1 to 7, S87 and the small ones are mended, but for what "stays open" names. The migration was changed in place; up, down and up again leaves nothing behind.

**Checked**: Go and web lint, types, `make drift`, client, unit tests, and 19 integration tests of what was touched, with the race detector. 49 faults put in, one at a time: 4 went unnoticed at first; for three the tests were sharpened, the fourth was code that did nothing and is gone. The run was stopped once from outside, and what was missing was repeated.

- **`same_words`**: a refused version stays known and is named. It is passed over only if the same version was imported again, or if it names no version. All versions of one day count. Of a release only the day is known, so the version before it counts for recordings up to two days after it.
- **Zips**: the header in front of each file has to agree with the directory, a second name (0x7075) has to be the same, and the files lie one behind the other from the first byte on. Tried with Info-ZIP and Python. zip64 is refused with what to do about it.
- **S87**: in `reciter_passages`, only for `reads_notes`, where something is read and there are notes.
- **Measured** with 201 Reciters and 501,000 files, on a busy machine: overview 42 ms (the first time 533 ms), a Surah 12 to 31 ms (the first time about 100), a page of files or uploads 11 to 14 ms.
- **The two lists**: the others count with `COUNT(*) OVER ()`, which suits hundreds of rows. Here `/audio-files` now needs a Reciter, and `/audio-uploads` a Reciter or a batch.
- **Names**: letters, vowel signs and digits are compared, with the Reciter and with who signed a confirmation that holds. So whoever signed a publisher's letter cannot be the one who listened. A new name or confirmation ends the checks it touches; for a commissioned Reciter another name also withdraws the confirmations.
- **The database refuses**: a file that steps back with nothing in its place, or at another time; a Reciter that is deleted or begins published; `published` without `reading_fixed_at` and a voice; `reading_fixed_at` without a whole Surah; measures that are incomplete or of another file.
- **Small**: `confirmed_on` before 2000 and `recorded_on` before 1900 are refused. What a killed API was storing is given up after an hour and counted nowhere. Samples that no confirmation named go after a day. `audio_uploads.created_by` has an index.

**Stays open**
- Whoever writes to the database can still invent measures that look right, or publish a Reciter whose Source, permission or audio check is missing: the latter is for C5b.
- A client that sends a large body to its end before it reads (from 8 MB) still gets a broken connection instead of the reason. Reading on would keep one of the four places for what is refused. The page should look at the size first (A3).
- A3: names only find mistakes, so the page asks the person who listened as well.
- C5b (S88): a passage that is not read keeps its Surah from being whole; `reciter_passages` with `NOT is_read` says which verse it is.
- Not measured: erasing a person with 500,000 uploads, now that there is an index.
