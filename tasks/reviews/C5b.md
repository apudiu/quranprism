# C5b · Offered or not

Head: the commit that carries this report, `work/v1` with U7 (f8c7ccc) merged in. Not pushed. What the review found is mended: "After the review", at the end, which counts where it differs from the rest.

**Contracts 1 is unclear about a demo, and I took the careful reading.** It skips the permissions and the voice confirmation for what is in state `demo`. A Source still has to be `approved` (one that is only proposed is not shown), what was commissioned still needs `recording`, and somebody still has listened to it. If a demo shall show content of proposed Sources, that is a change of the contract and one line in `offer_of_reciter`.

**Done**: all eight points of the brief. Migration `20261231170000`: the rule in `offer_of_reciter` and `offer_of_surah`, the view `offered_recitation`, `blocked_in`, `reciter_surahs`, the audio check with findings and clearings, triggers that keep them. Code in `recitation/{offers,audiocheck,endings}.go`, 11 staff routes, permission `reciter:publish`, `qp check:catalog` and its nightly job, purge, personal data, audit log, client. Note for others: `memory/what-is-offered.md`.

**Changed outside the module**: `NoPlaylists` is gone, `recitation` answers `catalog.Withdrawals` and wakes the look; `platform/queue` can run a job every few minutes; `platform/db` turns JIT off (it made one staff list take 2.3 s and not 0.1 s).

**Proved**
- The rule against a second version in Go over random catalogs: offered, why not, and where blocked. Each point broken alone and mended, 5 kinds, both modes. A new column in a table of the rule fails a test until somebody decides about it.
- 82 faults on purpose: 68 in SQL (52 in the rule and `blocked_in`), 14 in Go and queries. At first 6 went unnoticed (the Source of the Edition blocked in a country; a country allowed only with the newest text; a Reciter that does not exist; a listening to another text; an audio check with an open finding; two who tell at once). The tests were sharpened and all are noticed now. My first run of them was worthless: one failure left the database in demo mode and all later ones "failed" too. The run that counts has passing control runs before and after. The harness is not in the repository.
- The run with the race detector found what single tests had not: a helper of the `content` tests switched triggers off table by table, stopped at my new ones, and left the rest of the run without triggers. It is one statement now, over all tables. A transaction left open made my own command test hang instead of fail; it passes now. The limit of a random test of the catalog was 300 where 297 came up, and is 200.
- Publishing while the Source, a permission, the voice, the listening, a file, the text or the Edition changes. Text and Edition share no lock with publishing: both may succeed, and the view then says no.
- 200 Reciters, 510,996 files, 12,636 published Surahs, on a busy machine, JIT off: one Surah 3 ms, a Reciter 4 ms, a Surah in all voices 46 ms, a language 27 ms, all 160 ms (1.35 s before the permissions of a Reciter were fenced to be looked up once), all with only-newest-text permissions 2.3 s; `blocked_in` for 200 Reciters 62 ms; the 114 for staff 0.11 s; the look of every few minutes 0.7 s; what ends within 60 days 1.9 s; the check of the night 3.9 s.
- With the race detector: the touched part of `internal/app` (13 minutes) and all of `cmd/qp` pass, no race. Unit tests, lint, `make drift` and the types of the web parts pass.

**Settled**
- Withdrawing a Reciter sets it back to `draft`, with the reason in the audit log: contracts have no `withdrawn` for Reciters.
- Limits of findings are ours: silence over 3 s at an end or 5 s inside, more than 100 full samples a second, under -20 LUFS, a length beyond 1.8 times the Reciter's own pace (from 5 files on). They were tried on tones and made-up lengths, on no real recording.
- A finding that appears later (the same bytes elsewhere, another pace) does not withdraw a Surah. A wrong Bismillah answer: withdraw, check anew, publish.
- A country allowed only with the newest text is blocked for the whole Reciter while one of its Surahs has an older text.

**Not checked**: the full integration run (the coordinator's), real recordings, the files in the bucket (`check:catalog` looks at the database only).

**For the next**
- C7: ask `offered_recitation` and `blocked_in`, both, and nothing else.
- C5c, U4: implement `recitation.OfferListener`, register with `ListensToOffers`; do not take `Withdrawals`. A new listener hears only what ends from then on, so C5c sweeps the public bucket once itself. What came and went between two looks is told to nobody: copy by `offers_seen`.
- Reading of streamed files (later slice): the database refuses one for a verse that the voice does not read.

## After the review

Each with a test, and each taken back once to see that the test notices.

1. The same bytes as another Reciter's Bismillah or 1:1 are a finding. The exception holds within one Reciter, and there for any two of its Bismillahs: 95 and 97 write it differently, which made a finding of one file for all.
2. The look comes every 2 minutes whatever became of the last one, once a minute at most (River's own time slot, no argument of ours). A killed worker holds up nobody; the longest wait is about four and a half minutes. Before, it was up to 13.
3. S88 in the database: no file, hosted or streamed, for a verse that is not read, and `surah_files_sha256` counts such a file as none. All in the migration of this slice, `Down` brings the older functions back.
4. Publishing and ending a listening check lock the Reciter in the triggers (`FOR NO KEY UPDATE`), as the program does after the Source. Tried in both orders. The trigger on listening checks asks only when a check ends: erasing a member of staff would else wait for each Reciter.
5. Disjoint letters: 2:1, 3:1, 7:1, 19:1, 20:1, 26:1, 28:1, 29:1, 30:1, 31:1, 32:1, 36:1, 40:1, 41:1, 42:1, 42:2, 43:1, 44:1, 45:1, 46:1. Taken from the text (the verses without a vowel sign), and a test compares both. Their length is never a finding, for a reading either; they do not count for the pace. So a wrong file in such a place is found by the listener only.
6. `jit` is set after connecting.
7. S98: `text_is_latest` compares the notes as received. The counts of a comparison do not tell it (a passage of which a blank and a note differ counts as `text`), so the comparison of two texts has a new field `same_words_and_notes`, and the admin app asks that one.

**Personal data**: the new columns are in the lists of `personal_integration_test.go`. Reasons that staff write are treated as those of the catalog are: about a thing, they stay without who wrote them. What somebody opened goes with the account. `leaveTraces` leaves a clearing, an opening, an audio check and a decided Surah. S92: no new table and no entry of theirs in the log holds a name, only ids; those are erased.

**Gaps in the tests**: each of the 13 routes is refused with all rights but its own. `TestWhatStopsBeingOfferedIsToldOnce` passes twice in one database (`apptest` left the listeners there).

**The migration** up, down, up on a database of its own: both ups are the same, and down leaves exactly what the migrations before it make.

**What ends within 60 days** (109 s in the review): the rule knows a day only by the permissions, so a Reciter is asked once for each turn of its own ones (a beginning, an end, a follower), and not for each day on which anything ends anywhere. Today's state is asked only for whom a turn is ahead. In a catalog like that of the review (200 Reciters, 10,970 offered Surahs, 1,040 permissions, 60 days with an end) the old query took 134 s and the new one 1.5 to 2.2 s at load 11, with the same 170 rows. Most of it is the comparison of texts for voices that may only have the newest. The old query stands in the tests and is compared over random catalogs, 12 in each run: no difference in more than 100. `blocked_countries` finds the countries that are alike with one join, which helps the look, too.

**The six faults that nothing noticed** have a test each, and each is noticed now.

**One end told four times**: not found again. Four voices with one Surah each and no files, four who look at once, the check of the night beside them and a permission that ends: each Surah is told once, 5 rounds. An ending is one Surah, or one Reciter in countries for one reason, so one cause that ends four Surahs is four endings; the check withdraws Reciter by Reciter, so they may come in several looks. The invented Surahs of the review had no files, and the check, which also runs when a worker starts, takes all of them: that fits what was seen, but its rows are gone. Said in `memory/what-is-offered.md`.

**Left as it is**: a Surah without findings can be published without that staff opened one of its files.
