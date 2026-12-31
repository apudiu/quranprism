# C5b, review: which Surah of which voice may be heard, and where

Reviewed: `work/v1...eca28a6`. The report is written point by point of the brief; what is not listed as done is not looked at yet.

## 1. The rule, written a third time

Written from the contract alone, in Python, before the view was read: random catalogs as raw rows, `offered_recitation` and `blocked_in` compared with it, in both modes. 9,000 catalogs in both modes: 33,670 times a Surah was offered, 121,419 answers for a country about voices that offer something (known, unknown, `NULL`, `XX`, `UK`, lower case, empty), also with the database set to UTC+14 and UTC-11.
**No difference**, but one that the contract leaves open: an Arabic voice under a permission that holds only for the newest text. The view says yes (there is one Arabic text), and that is right.

## 2. The view line by line

Nothing found. Each point is written so that NULL counts as missing.

## 3. Coverage

- **The database lets a streamed file in for a verse of only added words that this voice does not read** (`20261231150000`, `keep_audio_file`: the branch for hosted files goes through `keep_audio_upload`, which asks `is_read`; that for streamed ones does not), and `surah_files_sha256`, on which `surah_stands`, the audio check and publishing rest, does not ask either. Tried: the row goes in, and the passage counts as covered. S88 says such a Surah is never published. Nobody writes streamed files yet; the slice that imports them would walk into it.
- Past the module, in two transactions at once: one publishes, the other withdraws the listening check (or exchanges a file) and commits first. Both succeed, and the Surah is offered though `surah_stands` says no, until the check of the night. The comment of `let_nothing_stand_that_fell` ("whoever writes past the program is stopped here") promises more. Through the module it cannot happen: all of it holds the Reciter.
- One statement past the triggers was refused each time (the list in the tests of the slice).

## 4. The audio check

- **A Bismillah with the bytes of another Reciter's Bismillah, or of another Reciter's 1:1, is no finding** (`audio_findings`, `same_bytes`): the exceptions for the Bismillah do not ask for the same Reciter. Tried with two voices through the routes: 0 findings both times.
- A Surah without findings can be listened to, checked and published without that anybody of staff fetched one of its files (`audio_openings` has 0 rows for it, and nobody is told).
- The very first file again after another one: checked anew, as it should be. A new finding, another Surah's file, another voice's file: the Surah stays. Another file of the Surah: gone at once.
- Lengths: the disjoint letters (2:1 and 19 more) are counted as 7 to 13 letters. At 28 hours for the whole Quran 2:1 may last 2.4 s before it is a finding, and nobody recites it that fast. So about 20 findings without a reason in each complete Arabic voice.
- Two neighbours exchanged, lengths true to their letters with 12 % spread: found in 31 % of all pairs, in 15 % from Surah 78 on. The rest only the listener finds.

## 5. Everything at once

Two who publish, two who withdraw, and beside them listening, audio checks, withdrawing and publishing the Reciter, new files and country blocks, 45 s, three times (in the first, the new files stopped early by a fault of my test): never offered with files or a check that are gone, in two runs that were counted 13,279 looks, 506 of them while something was offered; no answer 500, no deadlock. Six who publish at once: one 200, five 409. The purge of the Source against publishing and withdrawing from both sides, 5 rounds that were counted: nothing is left, nothing hangs.

## 6. What stopped

- Connections killed while it looks and while a listener writes, 6 rounds, 2 listeners: each ending written exactly once.
- **A worker that is killed while the look of every few minutes runs keeps the next ones out** (`queue.EachFewMinutes`, unique while one is `running`): tried, the next one is not queued until River gives the old one free after 10 minutes. A permission that ends in that time is told after up to 13 minutes, and contracts 1 says five. Changes by staff are not held up. Give the arguments the time slot, as `lookout.Check` does.

- **The same with the real program**: `qp serve:worker` killed by SIGKILL while the periodic look was `running`, a permission ended in that moment, a second worker started at once. The ending was written once, but only **10m20s after the kill**, when River gave the old job free (its second try did it). The Surah itself was gone from the view at once. An earlier run, over invented Surahs without real files, ended with 4 endings instead of 1; its rows were not looked at. Probably the check of the night took the invented ones away, each for itself; not proven.

## 8. Staff routes

Rights, wrong, unknown and empty ids, Surah 0 and 115, a text of another Edition: 401, 404, 409, 422 as they should be. 403 without the right: tried, see the end of point 10; no test of the slice asks for it on these routes by hand. What ends within 60 days, compared with my own rule asked for each of the 61 days, 1,400 catalogs in both modes: the same days and Surahs for all 853 voices that lose something.

## 7. Outside the module (read, not run)

- JIT off for the whole pool: right for these queries, and `SHOW jit` is tested. It is sent as a start parameter: a pooler such as PgBouncer in its standard setting refuses such a connection. Nothing here uses one; whoever puts one in has to know.
- The queue: see point 6. A failed look that waits for its next try holds up nobody, and two at once wait for the lock `offers`.
- `lookout.Check` runs as the last thing of a transaction of staff. Whoever is second in the same five seconds waits for the first one's commit on the unique key, and nobody holds something there that the first still needs, so no deadlock. Only the daily `NoticePermissions` calls it first; staff of that moment wait until its transaction ends.
- `behindTheTriggers` in one statement hides nothing: a statement that fails takes the switching off back with it. It now takes the triggers off all tables, not off seven, so a test that means to go past one trigger goes past all; all its users are in the tests of the Arabic text and mean a damaged database.
- The limit from 300 to 200: counts how often a kind comes up in a random test, not what is compared. Right.

## Read against the contract: a question

- A permission that holds only for the newest text (S15) is satisfied by an older text with the same **words**. If only a footnote changed, the older note goes on being shown. That is the contract by its letter (`text_is_latest`, older than this slice), but for a publisher who forbids old texts it may be the wrong side. S87 already counts notes as words for a voice that reads them, and `text_is_latest` does not. For the coordinator to settle.
- The migration back (`Down`) takes everything away in an order that works, by reading. Not run.

## 10. Faults

38 put in, one at a time, in the functions of the running test database, against the nine tests of the slice (not against all of `internal/app`). In the first run the control after the faults failed, for the reason given below; the six verdicts that rested on that test were taken again, with a clean control before and after. **32 noticed, 6 not.** All in the rule itself (`offer_of_reciter` 10, `uses_to_cover` 4, `offer_of_surah` 3, `listening_checks_of` 3, the view 1, `blocked_in_on` 3, `blocked_countries` 1) were noticed. Not noticed, worst first (the code is right, nothing holds it):

1. `audio_findings`: without `c.finding = n.finding`, clearing one finding of a file clears all others of it, so a Surah passes with clipping that nobody cleared because somebody cleared its cover.
2. `audio_findings`: `reads_added` the other way round in the count of letters. No test has a length of a translation at all, only of Arabic.
3. `keep_reciter_surah`: without the text having to be `published`.
4. `keep_reciter_surah`: without `reading_fixed_at IS NOT NULL`.
5. `keep_audio_check`: without `id = NEW.listening_check_id`, an audio check may name the listening of another Surah.
6. `surah_standings`: the oldest text and not the newest where staff name none.

3 to 5 are second guards behind the module, and the view asks for a published text by itself.

`TestWhatStopsBeingOfferedIsToldOnce` passes only once in a database (so not with `-count=2`): `apptest.empty` leaves `offer_listeners` as it is, and its listener "late" is then no new one. For the control runs that table was emptied by hand.

**403**: each of the 11 routes with nobody's right and with each of the four rights alone: only the right one gets in.

## 9. Speed

200 Reciters, 518,640 files, 10,920 published Surahs (10,696 offered), 960 permission records, of which 288 end within 60 days, on 60 different days. PostgreSQL 18.7 with 2 GB, JIT off as in the pool, called from `psql`, best of three. Other work ran on the computer: load 14 to 18 for the first column, 19 falling to 9 for the second.

| | no statistics | after `ANALYZE` | builder |
|---|---|---|---|
| one Surah of a Reciter | 9 ms | 12 ms | 3 ms |
| a Reciter | 12 ms | 14 ms | 4 ms |
| a Surah in all voices | 41 ms | 59 ms | 46 ms |
| a language | 31 ms | 31 ms | 27 ms |
| all | 1.9 s | 1.1 s | 0.16 s |
| `blocked_in` for 200 | 118 ms | 127 ms | 62 ms |
| the 114 for staff (worst of three) | 0.25 s (0.8 s) | 0.15 s (1.1 s) | 0.11 s |
| the look | 2.7 s | 1.5 s | 0.7 s |
| the night | 15 s | 3.6 s | 3.9 s |
| **ends within 60 days** | **over 90 s** | **109 s** | 1.9 s |

What a listener asks is fast, with and without statistics.

- **What ends within 60 days takes 109 s here** (`offers.sql`, `ListOffersEndingSoon`; load 25 falling to 11, no limit set). `later` asks the rule anew for every offered Reciter **times every day on which any permission ends**, also for the Reciters whom that day does not concern. No day at all costs 1.5 s, 3 days 7 s, 20 days 103 s (load 52), so 1.9 s holds only where few days differ. 60 different days is the worst this window can have, but each Source has its own dates, and a handful already gives 5 to 10 s. It is a page of staff, nothing on the server ends the request, and each reload holds one more connection. Ask each day only for the Reciters whom a record ending that day concerns.

## Still unchecked

The migration back was read, not run. The full integration run was not made. No real recordings: tones and invented texts only.
