**C1, reviewed at `a81234c`: not to be merged yet. The text itself is right in every code point; serious 1 to 3 come first, all small.**

**Serious**
1. *The check does not see the sajdah marks* (`content/ingest.go:141`, `compare` knows only Surahs and Ayahs; `C1.md` says "every row with the files"). Seen: with the row of 32:15 deleted, a 16th added at 2:255 as `reviewed: true`, or all four schools put on 32:15, a fresh API answers 200 and finds nothing. The next ingest repairs the first and third; **the 16th stays, also after an ingest**.
2. *When the check cannot run, the text stays open, and an API that starts is down altogether* (`content/service.go:49`, `module.go:30`). Seen with a damaged page in `ayahs`: Surah 2 still 200, `refused_since` empty, the job `retryable`; `serve:api` ends with exit 1, so no sign-in either, against S50. The same exit after 15 s while another transaction holds the row of `arabic_sources`. Nothing records when the last check passed, so nobody sees that there was none for days.
3. *No test compares the answers of the API with the pinned text* (`app/content_integration_test.go:62`). Seen: with one pause mark (U+06DA, in 1,486 Ayahs) taken out in `dto.go`, all tests of the slice pass.

**Small**
- A wrong letter is served until the next check, up to a day, plus caches. Seen: 200 before the check, 503 in every process after it. The pinned text is in the binary, so each answer could be compared with it before it goes out; that would also settle 2.
- A worker killed with -9 leaves its job `running` until River rescues it, one hour after its start (rescue seen, with the time set back). The same after a stop with a job that ignores its context. Slices with emails or exports have to know.
- `/v1/surahs/115/ayahs/1` says `ayah_not_found`, not `surah_not_found` (`handler.go:103`). `HEAD` answers 405. `/v1/surahs/+1` and `/01` answer like `/1`, so a cache keeps several copies.
- The Chinese meanings are the same as Quran.com's in 108 of 114, while `C1.md` says "written for this work". Where they come from has to be settled before they are called ours.
- `queue.go:31`: a job cut off after 20 s does not count as a failure; its attempt goes back to 0 (seen).

**Seen to be right**
- Text: my own download is byte for byte theirs, data file too. All 6,236 Ayahs from the API, with the 112 Bismillahs in front, give `9cf746b2…ecbf3`; 1, 9, 95, 97; numbers, Juz, Hizb, quarters, order, place and the 15 sajdahs fit Tanzil's data. The text is not in NFC, so nobody may normalise it.
- Arabic and Latin names belong to the right Surah (Tanzil, Quran.com). I read all 114 meanings in five languages: right Surah, nothing disrespectful; no native speaker did. The schools are as the cited page has them.
- Guard: letter, swap, deletion, Arabic name, Juz, place, Bismillah before 9: all close the text at the next check, and it opens after the repair at the next check or ingest. Ingest refuses and overwrites nothing. Sign-up, sign-in, refresh and sign-out work while the text is closed.
- Ingest: five at once; killed at 13 moments, always all or nothing; half-filled tables; another release refused. Migration down and up twice. Notices are in both files.
- Jobs: two workers do each job once; a rolled back one never runs; a 40 s job is cut off at 20 s and done by the next worker; a deaf one ends the process at 25 s; after `kill -9` of the leader 20 s without periodic jobs. 200 readers, 8,000 answers, all right, p99 42 ms. Every write 405; ETag, 304 and CORS right.

**Faults: 25 put in, 5 noticed** (Juz list, no source, daily job twice, `InTx` commits a failure, tatweel dropped). The 20 not noticed, all taken back:
- Text: the pause mark; Arabic names read from `tname`; order = place in the Mushaf; Makkah and Madinah exchanged; Latin names of 100 and 101, Chinese meanings of 91 and 92 exchanged; 53:62 laid to the Shafi'i; 84:21 without a school.
- Guard: check blind for the Arabic name, or for order and place; no check when the API starts; none after ingest; the job swallows its error; trigger without order and place; no lock around ingest (the primary keys may still protect).
- Jobs: `serve:worker` does none; `serve:cron` queues none; no soft stop; stop time left at 15 s; failed jobs not logged.

**Only read:** the old callers of `InTx` (same code path), compose. **Not checked:** worker and cron in Docker, production image, CDN, real migration of a new release, the auth tests, a printed Mushaf.
