---
name: catalog-rules
description: What whoever shows, stores or plays something with a Source, or adds a table that belongs to one, has to know about the module catalog
metadata:
  type: reference
---

**Is a use covered?** (`SRC-4`, `SRC-8`, `SRC-10`)

- `EXISTS (SELECT FROM permissions_for(use, source, edition, reciter, catalog_today(), text_is_latest))` in a join: PostgreSQL puts its text in the place of the call, so indexes work. `use_covered(…, country, …)` is one question for one country and is called for each row.
- **Neither asks whether the Source is approved**, the Edition published, or its Translator or language enabled. The view that listeners read through has to ask that as well.
- A day is one of UTC, and the last day counts as a whole. An unknown country is given as NULL; every value that is no ISO code (`UK`, `XX`, `fr`) counts as unknown too. Unknown means: only a worldwide permission counts, and only without any country block.
- `text_is_latest` NULL means no.
- What ends with a record comes from the view `permission_ending`, which asks the same rule about its last day and the day after, for each use, Edition and country.
- A record for Reciters never allows text or a recording of it.
- A record that follows another ends it on its own first day. The older one never comes back, even if the newer one is withdrawn.

**Changing something**

- Everything goes through `Service.write` (`modules/staff`, which every module for staff uses): one transaction, one audit row, one call of `Withdrawals.Check`. An operation that is new has to be added to `TestEveryChangeIsToldAndLogged`.
- `openSource` first when something is added to a Source: it locks the Source and refuses one whose purge was asked for. Store its files while the lock is held, or one could come after the purge has looked.
- A purge has two moments: `purge_asked_at`, when the rows go and nothing can be added any more, and `purged_at`, when the job found no file any more. In between it can be asked for again.
- An id that may be absent is a `*uuid.UUID`, in an address a `param.ID`. Never take `uuid.Nil` for "none was sent": somebody can send it.
- Records and their scope refuse changes by trigger. A constraint that may be broken by a request gets its answer in `byConstraint` (`errors.go`).

**A new table that hangs on a Source**, straight or through others, goes into `hangsOnSource` (`purge.go`), before the tables that it refers to; a test fails until it is there. A trigger that forbids deleting has to let the purge pass. Files of an Edition lie under `TextFiles(edition)`, those of a Reciter under `AudioFiles` and `RawTakes`. A purge also takes the recordings that another Source made of its Editions.

**Texts** (`text_versions`, `import_checks`, `segments`, `surah_comparisons`; package `texts` has all rules, without a database)

- Nothing but `texts.NewSegment` computes `spoken` and the fingerprints. That of `raw` is over `raw`, a NUL and `notes_raw`; the database computes it once more.
- `text_is_latest(version, surah)` answers `S15`, for one Surah or with NULL for all: the same words and the same notes (`S98`). The newest is the one *released* last, among those that passed the import check and were not refused.
- `changesBetween` (`comparison.go`) says which passages differ, and for which way of reading the added words: what decides whether a recording is touched.
- Only a purge deletes a text: `AllowTextPurge` first, in the same transaction, and only for a Source that is refused or withdrawn.
- When the rules of reading change, a text between its questions and its making ends as `refused` with `read_differently`: import it again. Texts that are made keep what they have.
- Each version remembers its `rules`, and the night checks it by those. Whoever changes `spoken`, how notes are cut out or `Whole` adds a number to `rulebook` (`segment.go`) and leaves the old one as it is: else every text there is would be withdrawn. `TestTheRulesOfANumberStay` fails if somebody forgets.
- What is not written in the one certain way (`[1]` or `(1)` with its note, once) is a place that a person answers. Add to the questions, never to what is taken for certain.
- The audit log outlives a purge: no words of a text or a file go in, also not in a message of a problem. `TestPurgingTakesTheTexts` looks for a word in every table.
- What a file says back goes through `refuse` or `shortened` (`read.go`), which cut it.
- A test that publishes calls `published`, which compares all 114 Surahs first (S81).
- **The text is published first, then its Edition**, which is refused with `edition.text` as long as it has no published text. An Edition stays `published` when its last text is withdrawn, by staff or by the night: the view for listeners (C5b) has to ask for `text_versions.state = 'published'` itself, or it offers an Edition without a text.
- Every segment refers to `ayahs`, so a test that imports calls `ingested` first, and one that empties `ayahs` empties `segments` with it.

**Tests**: `apptest` writes the mode `public`. `installation` cannot be changed; a test that needs `demo` sets `session_replication_role = replica` in its transaction. `apptest.Start` takes fx options, such as `fx.Decorate` for a double of `Withdrawals`.
