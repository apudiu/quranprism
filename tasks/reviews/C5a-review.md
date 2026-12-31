# C5a: review

Slice `git diff work/v1...2d4c186`. Tried with the built program (one API, two workers, a stack of its own), with integration tests of my own, and with faults put into a copy.

## Serious

1. **`same_words` passes over a version of the text that was refused** (`internal/db/queries/recitation.sql`, `ListTextsForRecording`, `v.state <> 'refused'`; `evidence.go`, `sameSince`). Versions 1, 2 (other words in 112:1) and 3 are there; staff refuse 2 because something is wrong with our import. Then a recording
   from 2021, and even one from the time when 2 was in force, is taken as read from 1, although whoever uploads names only 1 and 3 and the server has the row of 2. Before the refusal it answers `text_version_not_named`.
2. **Two versions released on the same day**: which one was in force is decided by the order of import (`ORDER BY released_at, created_at`). The one imported last wins, the other is not looked at: with 1.0.1 imported before 1.0.0, a recording is taken as read from 1.0.0, and the right answer is refused with "a version is missing: 1.0.1", which is there.
3. **A zip that names its files in two ways is taken** (`zip.go`, `plainEntry`): local names 002/001 where the directory says 001/002; a unicode path field (0x7075), which unzip shows instead of the name; two entries with one and the same local header. What staff see when they open the zip is another Ayah than the one the file goes to.

## Medium

4. **The list of 114 Surahs reads the whole text 228 times.** `reciter_passages` joins `segments` with a `CASE` that holds the Surah, so no index can be used. 499,854 files, 201 Reciters, load about 45: 1.9 s at best and 26 s the first time. The same function as two branches (`g.surah_id = p_surah`; Bismillah: `1`, `1`, `1` when `reads_bismillah AND p_surah NOT IN (1, 9)`): 114 fingerprints of files in 33 ms instead of 794 ms, the passages in 3.5 ms instead of 61 ms, the same 6,348 rows.
5. **`/audio-files` and `/audio-uploads` without a Reciter** count with `COUNT(*) OVER ()` over whole rows: about 200 MB written to disk for each request, 5 to 14 s and 2 to 21 s with 500,000 rows. With a Reciter 9 to 13 ms. Count apart, or ask for a Reciter.
6. **The narrator as a listener**: only `reciters.name` is compared. Accepted: the name that signed the voice confirmation, the name with a full stop or a zero-width space. A Reciter renamed to the name of a listener keeps the check. At the least compare with `confirmed_by` too, and look again when a name changes.
7. **Commissioned Reciter**: a statement signed by somebody else than the narrator is accepted, and `is_confirmed` stays after the Reciter was renamed. Show both names side by side, or refuse.
8. **No test notices** that `surah_files_sha256` takes files read from other words (see the faults). The code is right, but this function decides what a listening check stands for.

## Small

- `confirmed_on` in the year 1066 is accepted.
- After the API was killed its rows stay `storing` for a day: "measuring" in the overview, and counted in `discards`.
- A text version that is still being imported is named `""` in the refusal.
- A zip64 that did not have to be one (`zip -fz`, `zip` from a pipe) is refused with "its directory is not where it says"; say that it has to be saved as a plain zip.
- The comment of `isPlainZip` says nothing is in front of the files; data there is accepted (and not stored).
- A raw take that no confirmation names stays without a row until the Source is purged.
- The database alone, as a user that does not own the tables: a current file can be made not current with nothing in its place and with any `superseded_at`; a Reciter without files can be deleted; `measures` can be written by hand; an empty Reciter can be set to `published` (C5c).
- A client that sends the whole body before it reads gets a broken connection instead of the reason, from 8 MB on. curl and fetch of Bun get the answer.
- Erasing a person looks through all of `audio_uploads` (7.7 s with 500,000 rows, cold): no index on `created_by`.
- A release that is known by its day only counts from midnight UTC of that day, so a recording of the next day counts as read from it.

## S87: the smallest right way

In `reciter_passages`, before the migration is merged. For a Reciter who `reads_notes`, where the words are read and the segment has notes, the fingerprint is `sha256(<fingerprint of the words> || 0x00 || notes_raw)`; everything else keeps the bare one. `is_read` stays about the words (S88) and has to be created before the function. All else (trigger, overview, twins, `surah_files_sha256`, uploads) goes through that function and needs no change. The part about notes in `ListTextsForRecording` can go, which also closes a hole: today a changed note of 1:1 is not seen for the Bismillah of 112. Do it together with finding 4, it is the same function.

Tried in a copy: `TestARecitationFrom…`, `TestReciters`, `TestWhichTextWasRead` pass unchanged; a file of version 1 no longer counts for version 2 whose note is another. Do not take `raw_sha256` for it: then a file is lost when only the mark of the note stands elsewhere. Wanted besides: a test for it, the lines in `memory/recitation-rules.md` and in the contracts, and C5c has to look at notes for such Reciters when it says what a new text changes.

## Faults

56 put into a copy, one at a time, against the unit tests of the module and the integration tests of the slice: 45 noticed. Not noticed, the first six want a test:

1. `surah_files_sha256` takes files that were read from other words (what a listening check stands for).
2. `keep_audio_file` puts a hosted file to any upload, whatever its place, Reciter or text (`IF TRUE OR …`).
3. `keep_audio_file` takes a streamed file for any words.
4. `sameSince`: joined passages do not count; two versions with the same words but joined otherwise. The code is right.
5. `sameSince`: the day begins at midnight UTC and not where the day begins first.
6. The cleaner lets files go without holding the Sources (a race with the same file uploaded again).
7. A Reciter who is disabled between the first look and the lock.
8. Data behind the end of a zip (the check of the end record alone).
9. In `take`, the comparison of the opened file with its row; the bit rate in the job (looked at before too); the audio file in `ListFilesToLetGo` (its accepted upload protects it already). Second nets, no test needed.

## Seen to be right

- Killing the API and two workers with SIGKILL at random moments, 40 rounds; two uploads for one place; the cleaner while the very same files come again: one current file at each place, always the newest, no zip in halves, no file lost and none unknown.
- Uploads, changes of the policy, disabling and enabling, listening checks and raw takes at once for 12 s, then the Source withdrawn and purged in the middle: no invariant broken; nothing left of the Reciters of the Source or of a Reciter of another Source who read its Edition; the letter of the Source stays, as the catalog has it. A second purge is refused.
- The store stopped, paused and back: 503 `files_unavailable` (60 s for a file, 120 s for a zip while it hangs), a job waits and goes on, a rename waits up to a minute behind the upload.
- 22 operations with each of the rights alone: only the right one opens them; nobody 401, unconfirmed and disabled 403. Signed addresses: 15 minutes for a file, 5 for evidence; not for another file, another method, a longer time or the list of the bucket.
- 45 or so broken or hostile zips and 40 kinds of MP3: refused, but for those of finding 3; what is accepted is stored byte for byte. Six zips of Surah 2 with 262 MB at once: four taken in 17 to 25 s, two told to wait, 173 MB of memory at most, other requests 2 ms in the middle and 201 ms at worst (load 30 to 45).
- The move to `modules/staff`: the catalog differs only by names and the new Reciter fields.

## Not checked

The pages (there are none yet), restores from a backup, the real S3 of AWS, more than one API process at once, River's own rescue of a job whose worker is gone for an hour, ffmpeg with files made to attack it.
