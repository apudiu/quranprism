# PRD · Translation

Languages, translators and their exact published wording. Audio lives in [recitation.md](./recitation.md); who we accept content from lives in [sources.md](./sources.md).

Status: draft
Related: [content.md](./content.md), [recitation.md](./recitation.md), [sources.md](./sources.md), [admin.md](./admin.md), [compliance.md](./compliance.md), `docs/decisions/0002-translation-integrity.md`

## Why this model

A translator's name does not identify a text. One Spanish translator's text (Isa García) differs in about 46% of verses between two major sites, and publishers keep revising: one English translation changed words in about 1,177 verses in seven weeks while its audio stayed the same. So purity is tied to an exact, frozen text, not to a name.

```
Language > Translator > Edition > Text version (frozen) > Segments
                           └── Reciter > audio, matched to the text that was read
```

## Requirements

### Language and translator

- **TRA-1** — A Language is identified by its BCP 47 tag (e.g. `en`, `bn`, `es-419`, `zh-Hans`), native name (e.g. `বাংলা`), English name (e.g. `Bengali`), and direction (LTR or RTL).
- **TRA-2** — Arabic is a Language with the reserved code `ar`. It is the source language and has NO Translators; admin UI prevents adding Translators under it.
- **TRA-3** — A Translator is a named person or team, belongs to exactly one non-Arabic Language, and has an optional bio.

### Edition and text version

- **TRA-9** — An Edition is one published form of a Translator's work: Source, title, year, edition or ISBN if any, reviser if any, and verse-numbering scheme. A revised text under the same translator's name is a different Edition.
- **TRA-10** — A text version is a frozen snapshot of an Edition: publisher's version number, date retrieved, original file, and checksum. It is never changed after import.
- **TRA-5** — Translation text comes from the publisher or its official distributor. QuranEnc is the default for v1. The same text is never assembled from two sources.

### Segments

- **TRA-4** — Text is stored in segments. A segment covers one Ayah, or a run of consecutive Ayahs when the translator joined them. Joined text is stored once, never copied under each Ayah and never split by us.
- **TRA-11** — Each segment keeps three forms: the original text exactly as received; a structured form separating the translation, words the translator added in brackets, and footnotes; and the spoken text given to or read by the narrator.
- **TRA-12** — Bracketed words are part of the translation and are always shown, styled differently from the rest. Footnotes open on demand and are never read as if they were the translation.
- **TRA-6** — Completeness: a text version can be published only if every one of the 6,236 Ayahs is covered by exactly one segment, with no blanks. Partial texts stay in `draft`.
- **TRA-13** — Import matches by Surah:Ayah key, never by row order. Editions using another numbering scheme need an explicit mapping to the standard 6,236 numbering, or they are rejected.

### Updates

- **TRA-14** — When a publisher releases a new version, it is imported as a new text version beside the old one, with a verse-by-verse comparison. Listeners always see the version their recording was read from.
- **TRA-15** — A Surah moves to the newer version for a given Reciter once every segment whose spoken text changed has been re-recorded. Segments whose spoken text is unchanged keep their audio.
- **TRA-16** — If the publisher corrects a serious error, the affected Surah is withdrawn for that Reciter until it is re-recorded (whole-Surah coverage, `REC-6`, means one Ayah cannot simply be left out).

### Exposure and labelling

- **TRA-7** — Listeners see a Language, Translator or Edition only when at least one published Reciter has audio for it. Text without audio is admin-only.
- **TRA-8** — Translator name is shown wherever the text or its audio appears ([compliance.md](./compliance.md) `CMP-7`).
- **TRA-17** — Translations are labelled "Translation of the meanings of the Quran" in each UI language, never as the Quran itself.

## Rules / invariants

- **Purity**: within one Surah, each language comes from one Reciter, one Edition and one text version. A missing or withdrawn Ayah is never filled from another translation.
- Different Surahs may use different translators. When the translator changes, the listener is told (`LSN-9`).
- No one edits translation text: not admins, not scripts, not models. No machine translation, ever.
- Arabic must never have a Translator. A Translator's Language is immutable.
- Stored and served as plain UTF-8. No HTML, no markdown.

## Acceptance

- `GET /languages` returns Arabic plus only Languages with published audio.
- Creating a Translator under `ar` is rejected.
- Importing a file with a missing, blank, duplicated or unknown Ayah key fails and names the Ayah.
- Importing a text that repeats one passage under 2:26 and 2:27 flags it for review as a joined segment.
- Changing any stored segment makes the checksum check fail.
- After a new version is imported, the text shown during playback is unchanged until the Surah is re-recorded.
- Brackets and footnote markers survive import: the original can be rebuilt byte for byte.

## Open questions

- Showing listeners that a newer version of a verse exists — not in v1; revisit if the publisher asks.
- Search inside translation text — v2.
