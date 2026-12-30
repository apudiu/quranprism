# PRD · Compliance

Religious, legal, and ethical constraints. Many of these are inviolable and are also reflected in the **Hard constraints** section of the root `CLAUDE.md`.

Status: draft
Related: [content.md](./content.md), [translation.md](./translation.md), [recitation.md](./recitation.md), [sources.md](./sources.md), [funding.md](./funding.md), [privacy.md](./privacy.md)

## Requirements

### Inviolable rules (Hard constraints)

- **CMP-1** — **No ads, ever, anywhere in the app.** This includes marketing pages, profile pages, settings, and any UI surface. Funding is donations only. A plain-text Sponsors page is allowed under the limits in `FUN-3`; nothing ever interrupts listening.
- **CMP-2** — **No AI-generated or TTS audio anywhere.** Every audio file is human-recorded and added by an admin from an approved source. This applies equally to Arabic recitation and all translation narrations.
- **CMP-3** — **Translator-purity within a (Surah, Language) slot.** Structurally enforced because each Reciter is bound to exactly one Edition of one Translator (`REC-2`), and each recording to the exact text that was read (`REC-15`).
- **CMP-4** — **Whole-Surah Reciter coverage**: a Reciter's audio covers every Ayah of any Surah they appear in, exactly once (`REC-6`). Partial-Surah is rejected at publish.
- **CMP-5** — **Arabic recitation is never time-stretched or pitch-shifted.** When playback-speed control is added in a future release, it applies only to non-Arabic audio tracks; Arabic always plays at 1.0×. This preserves Tajweed pacing integrity.
- **CMP-6** — **Arabic Quran text source is fixed**: ingest only from the pinned Tanzil Uthmani Hafs text (`CON-4`). No editing of Arabic text by humans or machines once ingested.

### Translation labeling

- **CMP-7** — Every UI surface displaying translation text or playing translation audio shows the Translator's name (e.g., "Saheeh International"). This includes lock-screen controls.
- **CMP-8** — Publisher, edition, version and narrator are one tap away from the Translator's name.
- **CMP-16** — Translations are labelled as translations of the meanings, not as the Quran (`TRA-17`).

### Licensing

- **CMP-9** — Nothing is published without a written permission record (`SRC-4`). This covers text and audio.
- **CMP-10** — The licence and required credit are shown on the Reciter detail and the Sources page.

### Surah-specific religious rules

- **CMP-11** — Bismillah handling per CON-5: Surah 1 starts with Bismillah as Ayah 1; Surahs 2–114 except Surah 9 prefix Bismillah; Surah 9 has no Bismillah. UI and API enforce this.
- **CMP-12** — Sajdah ayahs are marked in UI (per CON-6) with a small neutral icon. The app does not tell listeners whether prostration is due; schools differ, also for recordings.
- **CMP-17** — Playback that the app stops by itself, such as the sleep timer, stops at the end of a passage, never in the middle of an Ayah.

### Disabled-account handling for Quran content

- **CMP-13** — Disabling a user (per ACC-7) never affects the Quran catalog (Surahs, Ayahs, translation text, audio). The catalog is shared content and is never modified by user moderation.

### Anti-abuse on sharing surfaces

- **CMP-14** — Comments on shared Playlists pass through a basic content filter (profanity / spam heuristics). Owner can override the filter to allow specific flagged comments. _(v2)_
- **CMP-15** — Public-link pages show user-written names and descriptions, so they include a "Report this content" link visible to anyone. An admin can disable the link, and the owner is told why (`ADM-19`).

## Rules / invariants

- The Hard constraints section of `CLAUDE.md` mirrors CMP-1 through CMP-6. Engineering reviews use the root document as the canonical reference.
- The compliance PRD itself is the source of truth for any soft constraint not promoted to root `CLAUDE.md`.
- A future feature that conflicts with any CMP-1 to CMP-6 is rejected at design review.
- The app states facts about differences between schools and translators. It does not rule on them.

## Acceptance

- A page-level audit (manual or automated) finds zero ad slots / ad scripts / ad SDK references in built artifacts.
- A Playlist or quick-listen setup with Arabic turned off plays translation audio only.
- A playback-speed control (when added) is greyed out / N/A for the Arabic track and active for non-Arabic tracks.
- The Translator name is visible on screen whenever translation text is visible or its audio is playing.
- A Reciter without a permission record cannot be published (422 error).
- Surah 9's first Ayah does NOT display a Bismillah; Surah 1's Ayah 1 IS Bismillah.

## Open questions

- **OQ-16** **Country rules, needs a lawyer before promoting the service there**: mainland China (foreign organisations may not provide online religious information services), Türkiye (audio Qurans need approval; translations can be blocked by court order), Punjab in Pakistan (translations may not be recorded without the Arabic), Malaysia (Quran apps need certification). `SRC-8` gives us the switch; which countries need it is undecided.
- **OQ-17** EU rules on user content (contact point, notice handling, EU representative) for public links — confirm what applies to a small service.
- **OQ-12** Which scholar to ask on: pausing recitation for translation, different reciters within one listening session, and listening while asleep.
