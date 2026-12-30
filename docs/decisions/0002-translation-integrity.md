# ADR-0002: Bind every recording to a frozen text version

Date: 2026-12-31
Status: accepted, made more exact on 2026-12-31 after the plan of v1 was attacked

## Context

The product promise is purity: a listener hears one translator's published wording, unedited and never mixed (`CMP-3`). The first PRD tied a Reciter to a Translator. That is not enough:

- **A name is not a text.** Isa García's Spanish translation differs in about 46% of verses between QuranEnc and Quran.com.
- **Texts change after they are recorded.** QuranEnc's Rowwad English changed words in about 1,177 verses between v1.0.20 and v1.0.22 (seven weeks). The audio did not change.
- **Translators join verses.** The Turkish Diyanet translation joins 1,409 of 6,236. Other platforms repeat the whole passage under each verse, so per-verse audio would repeat it too.
- **Upstream data has holes.** Rows can be missing without any error, which shifts every later verse if imported by position.
- **Brackets are ambiguous.** Some files use `[ ]` for footnote numbers and for the translator's own added words. Careless cleaning deletes wording.

Evidence and links: [translation sources](../research/translation-sources.md).

## Options considered

| Option | Outcome |
|---|---|
| Reciter bound to Translator, text updated in place | Eliminated. Screen and voice drift apart, and nobody can tell. |
| Always show the latest text, accept drift | Eliminated. Breaks the core promise. |
| **Edition, frozen text version, segment; audio matched by hash of the spoken text** | **Chosen.** |

## Decision

```
language ─< translator ─< edition ─< text_version ─< segment
source ──< edition, reciter                            │
source ──< permission                                  │ spoken_sha256
edition ─< reciter ─< audio_file >─────────────────────┘
```

- `edition`: source, title, year, ISBN, reviser, numbering scheme.
- `text_version`: upstream version, retrieved_at, original file kept in object storage, `sha256`. Rows are insert-only.
- `segment`: `(text_version, surah, ayah_from, ayah_to)`, `raw`, `structured` (translation, added words, note references), `footnotes`, `spoken`, `raw_sha256`, `spoken_sha256`. An exclusion constraint prevents overlaps; the publish check proves full coverage.
- `audio_file`: `(reciter, surah, ayah_from, ayah_to)`, `spoken_sha256`, `kind` (hosted or streamed), URL or object key, content hash, duration, loudness, and which text version was read and how we know. Insert-only; one row is current for each range **and spoken text**, so that recordings of two text versions can stand beside each other.

**Matching rule.** A Surah is playable for a Reciter on a text version when every segment has a current audio file with the same range and the same `spoken_sha256`. The version that is served is named once for each Reciter and Surah and changes only as a whole. A Reciter who does not read the translator's added words is matched by a fingerprint without them. So a new version that only renumbers footnotes keeps all audio, and one that rewords three verses needs three re-recordings.

**Arabic.** Pinned Tanzil Uthmani v1.1 with all marks. Checksum is over the 6,236 Ayah lines, because the file footer contains the current year:
`9cf746b2c7501b4497d5db95589b99feab1e641a04bf1856c55a74cba39ecbf3`.
The original is kept as is; Tanzil prefixes Bismillah to Ayah 1, and ingest separates it into its own item.

**Import check** (`ADM-17`). Match by `surah:ayah`, never by row order. Reject missing, blank, duplicate or unknown keys. Flag identical neighbouring verses as possible joined passages. Rebuild the original from the structured form and compare bytes.

**Playback passages** (`PB-20`). Overlay the segment ranges of all enabled layers and merge any that overlap. Each resulting run is one passage.

**Streamed audio.** Quran Foundation forbids rehosting, so its files are played from its servers. A weekly job fetches, hashes, compares and discards them.

## Consequences

**Positive**

- Text on screen always equals the voice, and this can be checked by a query.
- Corrections cost only the verses that changed.
- Every published verse can be traced to a publisher, version and file.

**Negative**

- More tables and an import review step before anything goes live.
- QuranEnc's terms ask republishers to update to the latest version. Keeping the version that was read needs its written agreement.
- Streaming ties part of the Arabic catalog to another organisation, which can end its terms with 30 days' notice. Keep at least one Arabic reciter hosted.
- Listeners' browsers contact the streaming source directly, which must be disclosed (`PRV-24`).

## References

- `prd/translation.md`, `prd/recitation.md`, `prd/sources.md`, `prd/playback.md`
