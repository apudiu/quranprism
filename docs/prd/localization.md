# PRD · Localization

The app speaks the listener's language, not just the audio.

Status: draft
Related: [listening.md](./listening.md), [translation.md](./translation.md), [accounts.md](./accounts.md)

## Requirements

- **LOC-1** — The UI is available in every language that has translation audio at launch, plus Bengali. Expected first set: English, French, Chinese (Simplified), Persian, Bengali.
- **LOC-2** — UI language and listening languages are separate choices. Changing one never changes the other.
- **LOC-3** — Right-to-left layout works from day one (Persian). Arabic verses always run right to left, whatever the UI direction.
- **LOC-4** — UI language follows the browser on first visit, can be changed without an account, and is remembered on the device. Signed-in users keep it on their account (`ACC-6`).
- **LOC-5** — Each UI language has its own page addresses, so people can find the app by searching in their language.
- **LOC-6** — Surah names are shown in Arabic, transliteration, and with their meaning in the UI language.
- **LOC-7** — A UI language ships only when listening, player, account and legal screens are fully translated. Any other missing text falls back to English.
- **LOC-8** — Religious terms in the UI are checked by a native speaker familiar with them. UI text may be drafted by any means; Quran translations may not (`TRA` rules).
- **LOC-9** — Emails follow the user's UI language. Privacy policy and terms are translated; the English version is authoritative.
- **LOC-10** — Dates, numbers and plural forms follow the UI language. Fonts cover every shipped script and Uthmani Arabic, and are served by us.

## Rules / invariants

- No text baked into images.
- When a new translation language gets audio, its UI language joins the plan for the next release. Missing UI text does not hold the audio back.

## Acceptance

- Switching to Persian mirrors the whole layout, including the player and seek bar.
- A Chinese browser lands on the Chinese UI; switching to English survives a reload.
- No untranslated text appears on listening screens in any shipped language.

## Open questions

- **OQ-4** Who translates and reviews each UI language.
