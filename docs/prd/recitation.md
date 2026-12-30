# PRD · Recitation

Voices and their audio: reciters of the Arabic and narrators of translations. Every voice is human.

Status: draft
Related: [content.md](./content.md), [translation.md](./translation.md), [sources.md](./sources.md), [playback.md](./playback.md), [admin.md](./admin.md), [compliance.md](./compliance.md), `docs/decisions/0002-translation-integrity.md`

## Requirements

### Who is reading

- **REC-1** — A Reciter is one voice in one Language, with a name (or "not named by publisher", `SRC-7`), a Source, and for Arabic a style (murattal, mujawwad, muallim). Two styles by one person are two Reciter records.
- **REC-2** — A non-Arabic Reciter is bound to exactly one Edition, and through it one Translator. The same person narrating two Editions is two Reciter records.
- **REC-3** — An Arabic Reciter has no Translator or Edition. They recite the source Arabic text directly.
- **REC-12** — Each Arabic Reciter records its reading (qira'ah/riwayah). v1 accepts Hafs 'an 'Asim only, so numbering and wording match the text on screen.
- **REC-13** — Arabic recitation is by men. Translations may be narrated by anyone.
- **REC-14** — Each non-Arabic Reciter records how they read: whether bracketed words are read, whether footnotes are read, and whether Bismillah is read.

### Audio

- **REC-4** — An AudioFile covers one segment (`TRA-4`): one Ayah, or the joined Ayahs. Arabic is always one file per Ayah. It is translation only or Arabic only, never both in one file.
- **REC-15** — Each non-Arabic AudioFile is tied to the exact spoken text that was read. Within a Surah, all of a Reciter's files match one text version.
- **REC-16** — Audio is either **hosted** (our own stored copy) or **streamed** (played from the Source's servers because its terms forbid copies). Both follow the same coverage and labelling rules.
- **REC-5** — Duration in milliseconds is stored for every AudioFile and is the source of truth for the playback timeline; the player never probes the file.
- **REC-17** — Measured loudness is stored for every AudioFile so the player can even out voices (`PB-28`). The audio itself is never altered.
- **REC-18** — Bismillah at the head of a Surah is its own item (`CON-5`), not part of Ayah 1. If a recording has none, the same Reciter's 1:1 is used.
- **REC-10** — Re-recording adds a new file and makes it current. Files are never overwritten; the old one is kept privately.
- **REC-11** — Hosted audio is MP3, mono or stereo, 64–192 kbps, stored as the Source delivered it. Maximum 5 MB per Ayah covered, enforced at upload.

### Coverage

- **REC-6** — **Whole-Surah coverage**: a Reciter must have audio covering every Ayah of a Surah exactly once. Partial Surahs are rejected at publish.
- **REC-7** — A Reciter may cover only some Surahs. Other Surahs are not selectable for that Reciter.
- **REC-8** — A Reciter can be published with at least one fully covered Surah, an approved Source, a permission record and human-voice confirmation (`SRC-4`, `SRC-6`).
- **REC-9** — For each Surah, a Reciter exposes the ordered list of audio with Ayah range, duration, loudness and URL. Clients build the queue and timeline from it.

## Rules / invariants

- **No AI-generated audio. No TTS. No voice cloning, no AI voice repair.** Inviolable.
- A Reciter's Language and Edition never change after creation.
- Coverage is enforced before a Surah is offered to anyone.
- Duration must be > 0 ms.
- Streamed audio is checked at least weekly; if a file is missing or has changed, the Surah is flagged for review.
- At least one Arabic Reciter should be hosted, so listening survives a Source ending its service.

## Acceptance

- Creating an Arabic Reciter with an Edition, or a Bangla one without, is rejected.
- Creating an Arabic Reciter with a riwayah other than Hafs is rejected.
- A Reciter with Ayahs 1–6 of Surah 1 cannot mark Surah 1 as covered.
- A Reciter whose text joins 2:26–27 covers both Ayahs with one file.
- Overlapping coverage, where two files both include 2:27, is rejected.
- Re-recording an Ayah gives a new URL; the old file is no longer served.
- `GET /reciters/:id/surahs` returns only fully covered Surahs.

## Open questions

- Other readings (Warsh, Qalun, Doori) — v2; numbering differs from Hafs, so they need their own mapping.
- **OQ-5** Which Quran Foundation recitations to offer at launch, and which is the default.
