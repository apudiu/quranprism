# C5b · Offered or not

Head: the commit that carries this report, `work/v1` (e664e9f) merged in. Not pushed.

**Contracts 1 is unclear about a demo, and I took the careful reading.** It skips the permissions and the voice confirmation for what is in state `demo`. A Source still has to be `approved` (one that is only proposed is not shown), what was commissioned still needs `recording`, and somebody still has listened to it. If a demo shall show content of proposed Sources, that is a change of the contract and one line in `offer_of_reciter`.

**Done**: all eight points of the brief. Migration `20261231170000`: the rule in `offer_of_reciter` and `offer_of_surah`, the view `offered_recitation`, `blocked_in`, `reciter_surahs`, the audio check with findings and clearings, triggers that keep them. Code in `recitation/{offers,audiocheck,endings}.go`, 11 staff routes, permission `reciter:publish`, `qp check:catalog` and its nightly job, purge, personal data, audit log, client. Note for others: `memory/what-is-offered.md`.

**Changed outside the module**: `NoPlaylists` is gone, `recitation` answers `catalog.Withdrawals` and wakes the look; `platform/queue` can run a job every few minutes; `platform/db` turns JIT off (it made one staff list take 2.3 s and not 0.1 s).

**Proved**
- The rule against a second version in Go over random catalogs: offered, why not, and where blocked. Each point broken alone and mended, 5 kinds, both modes. A new column in a table of the rule fails a test until somebody decides about it.
- 82 faults on purpose: 68 in SQL (52 in the rule and `blocked_in`), 14 in Go and queries. At first 6 went unnoticed (the Source of the Edition blocked in a country; a country allowed only with the newest text; a Reciter that does not exist; a listening to another text; an audio check with an open finding; two who tell at once). The tests were sharpened and all are noticed now. My first run of them was worthless: one failure left the database in demo mode and all later ones "failed" too. The run that counts has passing control runs before and after. The harness is not in the repository.
- The run with the race detector found what single tests had not: a helper of the `content` tests switched triggers off table by table, stopped at my new ones, and left the rest of the run without triggers. It is one statement now, over all tables. A transaction left open made my own command test hang instead of fail; it passes now. The limit of a random test of the catalog was 300 where 297 came up, and is 200.
- Publishing while the Source, a permission, the voice, the listening, a file, the text or the Edition changes. Text and Edition share no lock with publishing: both may succeed, and the view then says no.
- 200 Reciters, 510,996 files, 12,636 published Surahs, on a busy machine, JIT off: one Surah 3 ms, a Reciter 4 ms, a Surah in all voices 46 ms, a language 27 ms, all 160 ms (1.35 s before the permissions of a Reciter were fenced to be looked up once), all with only-newest-text permissions 2.3 s; `blocked_in` for 200 Reciters 62 ms; the 114 for staff 0.11 s; the look of every 3 minutes 0.7 s; what ends within 60 days 1.9 s; the check of the night 3.9 s.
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
- U7: the merge conflicts in `recitation/personal.go` and the generated `querier.go` (tried, not done): keep both sides, then `make sqlc`.
