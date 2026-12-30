# PRD · Listening

The way in: open the site, choose, listen. No account and no playlist needed.

Status: draft
Related: [playback.md](./playback.md), [recitation.md](./recitation.md), [playlists.md](./playlists.md), [localization.md](./localization.md)

## Requirements

### Quick listen

- **LSN-1** — Listening never requires an account, and no prompt to sign up interrupts it.
- **LSN-2** — Quick listen has three choices: what to play (a Surah, an Ayah range, or a Juz), which languages in which order, and one reciter per language. Then play. Nothing needs saving first.
- **LSN-3** — First visit is ready to play: Arabic plus the browser's language if we have audio for it, each with a default reciter chosen by admin. If we have no audio for that language, say so plainly and start with Arabic only; the listener picks from there.
- **LSN-4** — The last setup (languages, order, reciters, volumes, pauses) is remembered on the device and used next time.
- **LSN-5** — Arabic comes first when enabled, is on by default, and can be turned off. Same rules as playlists (`PL-7` to `PL-9`).
- **LSN-6** — "Save as playlist" turns the current setup into a playlist. A guest is asked to sign in at that point, and the setup survives sign-up.

### Choosing a reciter

- **LSN-7** — The path is language, then reciter. Each entry shows narrator, translator, edition, publisher and how many Surahs are covered, with a short sample to play.
- **LSN-8** — Only reciters covering the chosen Surah can be picked for it. When a selection spans several Surahs, missing ones are filled as in `PL-11` to `PL-13`, offering the same Edition first.
- **LSN-9** — When the translator changes between Surahs, the setup screen says so beforehand and the player shows the new translator's name as that Surah starts.

### Finding things

- **LSN-10** — Browse all Surahs and Juz. Search by Surah name in Arabic, transliteration or the UI language, by number, or by reference such as `2:255`.
- **LSN-11** — Every Surah and Ayah has its own address that can be shared. The link can carry the setup (languages and reciters) but no personal data.
- **LSN-12** — Starting on one page and moving to another does not stop playback.

### Access

- **LSN-13** — Installable web app for phone and desktop. No app store needed in v1.
- **LSN-14** — Meets WCAG 2.2 AA: full keyboard and screen-reader use, readable contrast, adjustable text size, and no motion that can't be turned off.
- **LSN-15** — Usable on a slow mobile connection: playback starts within 3 seconds on a 1.5 Mbps connection, and the next passage is loaded ahead.

## Rules / invariants

- Nothing interrupts a recitation: no prompts, no donation requests, no sign-up walls.
- No rankings, popularity counts or recommendations of translators or reciters.

## Acceptance

- A first-time visitor with a French browser reaches French playback after Arabic with one tap.
- A first-time visitor whose language has no audio is told so, and can still press play for Arabic.
- Reloading the page restores the last setup without an account.
- Searching `2:255`, `Baqarah` or `البقرة` finds the right place.
- Opening a shared link plays the same Surah with the same languages and reciters.
- Choosing Juz 30 with a reciter covering only part of it lists the uncovered Surahs before play.

## Open questions

- **OQ-3** Letting visitors register interest in a language without audio.
- **OQ-13** Whether to suggest ta'awwudh ("I seek refuge…") before playback — ask a scholar.
