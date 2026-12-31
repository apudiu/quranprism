---
name: recitation-rules
description: What whoever offers, moves, checks or uploads recordings has to know about the module recitation
metadata:
  type: reference
---

**Which file is which Ayah**

- `reciter_passages(reciter, version, surah)` (migration `20261231150000`) is the only place that says which files a Reciter needs for a text and with which fingerprint. Ayah 0 is the Bismillah. For Arabic the version is NULL. Never compute a fingerprint elsewhere, and never join `audio_files` by Ayah alone: the range **and** `text_sha256` belong to it, and `is_current`.
- `is_read(fingerprint)` is false where a passage has only added words and the Reciter leaves them out. No file can be uploaded there, so such a passage stays missing.
- `surah_files_sha256(reciter, version, surah)` is NULL until every passage but the Bismillah has a file. The view `listening_check_list` asks it anew each time (`holds`): use the view, not `ended_at`.
- For a Reciter with `reads_notes`, the fingerprint covers the notes of a segment too (S87), so it equals none of the columns of `segments`: a note that changed makes their file one for other words. C5c: when it says what a new text changes for such a Reciter, look at `reciter_passages` of both versions, or at notes as well, and not only at the words.
- A passage of only added words that is not read keeps its Surah from ever being whole, and so from being published (S88). The database lets no file in for one, hosted or streamed, and a file that is there all the same covers nothing. `Offer.never_read` names the verse to staff.

**Changing something**

- Everything goes through `Service.write` (`staff.Writer`), after `lockReciter`: first the rows of its Sources (its own and that of its Edition), then its own. A new operation is added to `TestEveryChangeOfARecitationIsToldAndLogged`.
- An upload is a row first (`storing`), then its file, then `waiting` and a job, all while the Sources are held. `measured` waits for the rest of its zip. Only `finish` makes files, for the whole batch in one transaction.
- What is current is decided by `audio_uploads.number`, the order of arrival, not by which job ends first.
- `audio_files` is never updated but to step back, and never deleted but by a purge. The triggers say so to everybody.
- A file steps back only when another takes its place in the same transaction, or when what the Reciter reads changes in it (`read_since`). `measures` have to name the file (`sha256`, `bytes`) and be whole.
- `published` needs `reading_fixed_at` and a voice confirmation that holds, and `reading_fixed_at` a whole Surah. The rest is in [[what-is-offered]].
- Another name for a commissioned Reciter withdraws the voice confirmations, and any new name or confirmation ends the listening checks of whoever has it (`names.go`). Comparing names finds mistakes and proves nothing, so the page asks the person as well (A3).
- `listened_by` and `confirmed_by` can be a dash: a member of staff whose account was erased (S92). It equals no name, and the proof counts as before. A name that belongs to somebody of ours who is still there stays (`isNameOf`). The triggers let only that through, in a transaction that says whom it erases (`only_forgets_the_name`). Whoever adds a column with the name of somebody of ours, also inside of `audit_log.changes`, does it in the same way.
- `reading_fixed_at` has to be set in the transaction that publishes the first Surah of a Reciter. From then on what is read cannot change.
- `audio_tidy` (each hour) queues lost jobs, gives up what did not arrive within an hour, deletes samples of raw takes that no confirmation named within a day, and what was refused a day ago unless another row needs the same file: the key is the fingerprint, so two rows may share one file.
- The API cannot delete a file: its keys do not allow it. That is always work for a job.
- `/audio-files` needs a Reciter, `/audio-uploads` a Reciter or a batch: over all of them they would count half a million rows for each page.

**Tests**: tones only (`tone(t, n)`, each number another file). `atStudio` gives an Edition, `recited` a text with a joined passage and one of only added words. A test client may send four uploads at a time; the fifth gets `uploads_busy`.
