# First attack on the plan of v1

2026-12-31, by somebody who did not write it. Result: 15 serious findings; C1 to C7 were not to be started by that text. All are answered in
`tasks/plans/V1-CONTRACTS.md`, which names them as (A1) to (A15). "Checked" was run or measured, the rest read.

| # | Finding |
|---|---|
| A1 | One current file per range cannot hold recordings of two text versions: with the first new recording the old version loses its coverage |
| A2 | The fingerprint is copied from the version that the uploader picks, so it proves nothing about what was read. Checked: audio of early 2026 beside a text of December that changed about 1,175 verses |
| A3 | Bismillah: 1:1 borrowed from a Surah that is not offered; a joined 1:1–2; ayah 0 unchecked; heard twice when read inside the first Ayah (checked: lengths of 2:1 in one recording speak for it); Tanzil writes it differently before 95 and 97 (checked) |
| A4 | A file that is replaced while somebody listens: 404, or two versions in one Surah |
| A5 | Translation text in cached pages can differ from the voice, and shows what is blocked or withdrawn |
| A6 | A narrator who leaves out added words: a change in brackets goes unnoticed |
| A7 | A streamed file that changed at the source stays offered |
| A8 | Edition and Reciter may have different Sources; uses in several records; countries of a permission |
| A9 | Demo: a Source that declined comes back, files open without a link, answers cached, a view cannot see a setting |
| A10 | "Gone at once" is untrue with caches, a job and a CDN |
| A11 | Nothing can be deleted, though terms and `SRC-19` demand it |
| A12 | A disabled Language disappears from playlists that have it (`ADM-2`) |
| A13 | Personal data without a foreign key: attempts to sign in, names in notifications, archives, job arguments, labels; addresses in the request log (`PRV-16`) |
| A14 | No home: sponsors, writing the change log, listening check, the web app of a demo, the job behind `PL-21`, the assessment of `PRV-23` |
| A15 | An iPhone does not let a page set the volume of an audio element |

Small ones that were taken over: periodic jobs in every River client, the transaction for River, `btree_gist`, CORS and `Vary` behind the CDN, equal neighbours, notes in the fingerprint, late positions after sync was
turned off, the long seek (S8), the flag for S15, the host of al-Husary's files, names in the audit log, order and size of slices.

Not looked at: the web lanes, `packages/ui`, a real iPhone, a CDN, ffmpeg on short Ayahs.

## Second look, at the changed text

A1, A5 to A7 and A11 to A15 hold. 13 points were made more exact and are in the contracts: files that cannot be loaded; Bismillah for each Surah and not for each Reciter (checked: one recording has long and short first Ayahs); items that meet in a joined
passage; one function for countries; pages made from private answers; what the demo opens and skips; `Withdrawals.Check` without Reciters; purge of recordings of a declined text; the newest version that passed the check; the version in force on the day of a recording; `public_file` with an end;
an outage at a source; when the reading policy may change. C1 could start as it was.
