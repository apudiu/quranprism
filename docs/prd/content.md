# PRD · Content (Surah, Ayah)

The canonical Quran text catalog: 114 Surahs, all Ayahs, and their structural metadata. Read-only for end users; managed by admin.

Status: draft
Related: [recitation.md](./recitation.md), [translation.md](./translation.md), [admin.md](./admin.md), [compliance.md](./compliance.md)

## Requirements

Stable IDs — never renumber.

- **CON-1** — The catalog contains all 114 Surahs with stable numeric IDs (1–114) matching Mushaf order, and 6,236 Ayahs in the standard Hafs (Kufan) numbering.
- **CON-2** — Each Surah has: Arabic name (in Arabic script), English transliteration, meaning in each UI language, Makki/Madani classification, revelation order (1–114, distinct from Mushaf order), total ayah count.
- **CON-3** — Each Ayah has a stable numeric ID within its Surah, and the canonical Arabic text (Uthmani script, Hafs an Asim qira'at).
- **CON-4** — The source of truth for Arabic text is the Tanzil Uthmani text, version 1.1, with pause and sajdah marks. It is the same text Quran.com serves (all 6,236 Ayahs compared, no differences), under a licence that lets us keep it. The original file is stored unmodified with its checksum and copyright notice; no in-house Arabic transcription.
- **CON-10** — Tanzil is credited with a link to tanzil.net wherever sources are listed.
- **CON-5** — Bismillah handling follows standard Mushaf convention: in Surah 1 (Al-Fatiha), Bismillah is Ayah 1 of the Surah; in Surahs 2–114 except Surah 9 (At-Tawbah), Bismillah is a separate item at the Surah head, NOT a numbered Ayah and not part of Ayah 1's text; Surah 9 has no Bismillah at all.
- **CON-6** — Fifteen sajdah Ayahs are marked. Schools of law differ on two of them (22:77 and 38:24) and on some others, so each mark records which schools differ. The UI shows the same neutral marker for all, with the difference explained on tap. No ruling is given.
- **CON-7** — Each Ayah carries its Juz (1–30) and Hizb (1–60) membership for navigation purposes.
- **CON-8** — End-user APIs expose Surah and Ayah read endpoints (list Surahs, get Surah, list Ayahs in Surah, get Ayah). Mutations are admin-only.
- **CON-9** — Surah and Ayah IDs are referentially stable across the lifetime of the app. A new Tanzil release is adopted only as a reviewed change showing every differing Ayah; it never renumbers.

## Rules / invariants

- Arabic text is the inviolable source content. **Never** generate Arabic via TTS or model output; ingest only the pinned Tanzil file.
- The 114 Surahs are fixed by religion; no admin-created Surahs.
- Surah 9 (At-Tawbah) must never display or play a Bismillah prefix — UI and API enforce this.
- The sajdah list is not user-editable.
- Every Ayah's checksum is verified at import and on a schedule. A mismatch blocks release and alerts admin.
- Arabic from different encodings is never compared or mixed as raw text.

## Acceptance

- `GET /surahs` returns 114 entries with the fields in CON-2.
- `GET /surahs/1/ayahs/1` returns Bismillah as the first ayah's Arabic text (per CON-5).
- `GET /surahs/9/ayahs/1` returns an ayah that does NOT begin with Bismillah text, and the Surah record indicates `bismillah_prefix: false`.
- `GET /surahs/2/ayahs/1` returns the first numbered ayah of Al-Baqarah without Bismillah; the Surah record indicates `bismillah_prefix: true`.
- Exactly 15 Ayahs carry a sajdah mark; 22:77 and 38:24 list the schools that differ.
- Each Ayah includes its `juz` (1–30) and `hizb` (1–60) fields.
- Re-running the ingest job leaves the catalog byte-identical (no Surah or Ayah ID changes).
- Altering one character of a stored Ayah makes the checksum check fail.

## Open questions

- **OQ-11** Have a scholar confirm the wording of the sajdah note and the exact Ayah (38:24 or 38:25) named by each school.
- Exposing Word-by-word (kalimah-level) metadata for highlighting during playback — v2.
