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
- The fingerprint does not cover notes. For a Reciter with `reads_notes`, a note that changed does not show in it; only the evidence `same_words` looks at notes.

**Changing something**

- Everything goes through `Service.write` (`staff.Writer`), after `lockReciter`: first the rows of its Sources (its own and that of its Edition), then its own. A new operation is added to `TestEveryChangeOfARecitationIsToldAndLogged`.
- An upload is a row first (`storing`), then its file, then `waiting` and a job, all while the Sources are held. `measured` waits for the rest of its zip. Only `finish` makes files, for the whole batch in one transaction.
- What is current is decided by `audio_uploads.number`, the order of arrival, not by which job ends first.
- `audio_files` is never updated but to step back, and never deleted but by a purge. The triggers say so to everybody.
- `reading_fixed_at` has to be set in the transaction that publishes the first Surah of a Reciter. From then on what is read cannot change.
- `audio_tidy` (each hour) queues lost jobs, gives up what never arrived, and deletes what was refused a day ago unless another row needs the same file: the key is the fingerprint, so two rows may share one file.
- The API cannot delete a file: its keys do not allow it. That is always work for a job.

**Tests**: tones only (`tone(t, n)`, each number another file). `atStudio` gives an Edition, `recited` a text with a joined passage and one of only added words. A test client may send four uploads at a time; the fifth gets `uploads_busy`.
