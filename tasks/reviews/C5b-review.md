# C5b, review: which Surah of which voice may be heard, and where

Reviewed: `work/v1...eca28a6`. The report is written point by point of the brief; what is not listed as done is not looked at yet.

## 1. The rule, written a third time

Written from the contract alone, in Python, before the view was read: random catalogs as raw rows, `offered_recitation` and `blocked_in` compared with it, in both modes. 9,000 catalogs, about 40,000 Surahs and 200,000 answers for a country (known, unknown, `NULL`, `XX`, `UK`, lower case, empty), also with the database set to UTC+14 and UTC-11.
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

Two who publish, two who withdraw, and beside them listening, audio checks, withdrawing and publishing the Reciter, new files and country blocks, 45 s, three times: looked 18,000 times, never offered with files or a check that are gone; no answer 500, no deadlock. Six who publish at once: one 200, five 409. The purge of the Source against publishing and withdrawing from both sides, 10 rounds: nothing is left, nothing hangs.

## 6. What stopped

- Connections killed while it looks and while a listener writes, 6 rounds, 2 listeners: each ending written exactly once.
- **A worker that is killed while the look of every few minutes runs keeps the next ones out** (`queue.EachFewMinutes`, unique while one is `running`): tried, the next one is not queued until River gives the old one free after 10 minutes. A permission that ends in that time is told after up to 13 minutes, and contracts 1 says five. Changes by staff are not held up. Give the arguments the time slot, as `lookout.Check` does.

## 8. Staff routes

Rights, wrong, unknown and empty ids, Surah 0 and 115, a text of another Edition: 401, 403, 404, 422 as they should be. What ends within 60 days, compared with my own rule asked for each of the 61 days, 1,400 catalogs in both modes: the same days and Surahs for all 853 voices that lose something.

## Still open

Points 7, 9 and 10.
