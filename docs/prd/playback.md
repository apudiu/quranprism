# PRD · Playback

The player: what is heard, what is seen, and how it behaves. Applies to quick listen and playlists alike.

Status: draft
Related: [listening.md](./listening.md), [playlists.md](./playlists.md), [recitation.md](./recitation.md), [translation.md](./translation.md), [privacy.md](./privacy.md)

A **setup** is what is being played: items plus an ordered stack of layers (one language and reciter each). It comes from quick listen or from a Playlist.

## Requirements

### Sequence model

- **PB-1** — Playback goes through the setup's items in order, one passage at a time (`PB-20`). For each passage, every enabled Language plays in `language_stack` order before moving on.
- **PB-2** — Arabic, when enabled, plays first for each passage (PL-7).
- **PB-3** — Audio comes from the Reciter chosen for that (Surah, Language) (PL-10).
- **PB-4** — The per-Language volume_pct from the setup (PL-17) scales the language's track gain.
- **PB-20** — **Passages**: a passage is the smallest run of Ayahs that no enabled layer's segment crosses. Usually it is one Ayah. When a translator joined Ayahs, the Arabic for all of them plays first, then each translation once. Nothing is repeated or cut. An item starting or ending inside a joined passage is extended to the whole passage, and the player says so.
- **PB-21** — **Bismillah** plays once at the head of a Surah, in each enabled layer, when playback starts from its first Ayah. Never for Surah 9; for Surah 1 it is Ayah 1. Starting mid-Surah does not add it.
- **PB-22** — **Pauses**: a short adjustable silence between languages, and another between passages (0–10 s each, default 0.5 s). Files never overlap or run into the next Ayah.

### Player view

- **PB-23** — The player stays visible on every page, and playback continues while browsing (`LSN-12`).
- **PB-24** — The listening view shows the current passage: Arabic plus its text in each enabled language, with the one being read highlighted, and Surah and Ayah number. The next passage follows automatically.
- **PB-25** — Translator name is always visible beside its text; reciter or narrator name beside the audio (`CMP-7`). Bracketed words are styled apart and footnotes open on tap (`TRA-12`).
- **PB-26** — The listener can hide the text, or hide it per language. Names stay visible.

### Background play

- **PB-27** — Playback continues through language and Ayah changes with the screen locked or another app open, on current iPhone Safari and Android Chrome, both installed and in the browser. Lock-screen controls offer play, pause, previous and next, and show Surah:Ayah, language, translator and reciter.

### Sound

- **PB-28** — Voices are evened out so a translation is not noticeably quieter or louder than the Arabic. This is a constant volume change per file at playback, on top of the listener's mix. No compression, no pitch or tempo change, no edited files.

### Seek modes

- **PB-5** — Two seek modes are supported, selectable via a UI toggle near the seek bar:
  - **Surah-seek (big seek)**: seek bar maps to the setup's full logical timeline (sum of all AudioFile durations and pauses across enabled Languages and items). Dragging lands on the nearest passage boundary. Small playback pauses during the jump are acceptable.
  - **Within-ayah seek**: seek bar maps to the audio file currently playing. Dragging scrubs continuously to any millisecond offset inside that file.
- **PB-6** — The Surah-seek logical timeline is computed from `duration_ms` metadata (REC-5); no file probing required.
- **PB-7** — Switching between seek modes does not affect playback state (current passage, current Language, current offset).

### Repeat modes

- **PB-8** — Repeat passage: the current passage, in all enabled Languages, repeats a chosen number of times (1–99) or until turned off, then playback moves on.
- **PB-29** — Repeat range: a chosen run of Ayahs repeats a chosen number of times or until turned off.
- **PB-9** — Repeat all: when the last item finishes, playback restarts from the first.
- **PB-10** — One repeat selector with four states: Off / Passage / Range / All.

### Sleep timer

- **PB-30** — Stop after a chosen time (5–120 minutes) or at the end of the Surah. When the time is up, the current passage finishes in all languages, then playback stops (`CMP-17`).

### When something fails

- **PB-31** — If a file cannot load, playback pauses, retries, and then offers retry or skip. An Ayah is never skipped silently and never replaced by another reciter.
- **PB-32** — If a chosen Reciter becomes unavailable (withdrawn, or blocked in this country), the player says which language and Surah is affected and continues with the remaining layers.

### Progress

- **PB-11** — Resume position is `(item_index, surah, ayah, language, offset_ms)`, kept per Playlist and once for quick listen.
- **PB-12** — On "resume where you left off", playback starts from that position using the currently saved language stack, Reciter selections, and volume mix. No frozen UI state. If that language or reciter has changed, it starts at the beginning of the passage.
- **PB-33** — By default the position is stored on the device only. Signed-in users may opt in to sync, or to a full listening history (`PRV-19`). PB-13 to PB-16 apply only when sync is on.
- **PB-13** — Progress updates are written at most once per 5 seconds while playback is active to limit DB churn. Pause writes immediately.
- **PB-34** — Listening history, when turned on, shows the listener what they heard and when, with totals and streaks. It is visible to nobody else and can be cleared at any time.

### Multi-device

- **PB-14** — A User may play a Playlist on multiple devices simultaneously. No active-session lock.
- **PB-15** — Progress writes are **last-write-wins**: the most recent write wins; older writes are dropped.
- **PB-16** — A device that is not actively playing does NOT write progress; it shows the synced position from the server.

### Player volume

- **PB-17** — The global player volume (0–100, default 100) is a device-local persistent setting (like YouTube). Stored in browser localStorage / native preferences, not in the server-side User record.
- **PB-18** — Effective output for any track = `volume_pct[lang] × global_player_volume`, after voices are evened out (PB-28).
- **PB-19** — The global player volume is NOT synced across devices. Each device remembers its own.

## Rules / invariants

- Playback always advances by full passages; no mid-Ayah skipping (except via user-initiated seek).
- The Language order is fully determined by `language_stack`.
- The two seek modes are independent UI affordances; they share the same underlying playback state.
- Progress writes never race-overwrite a newer write: server validates `updated_at` ≤ now.
- Multi-device writes do NOT push notifications to inactive devices; inactive devices fetch on demand.
- Text on screen always matches the voice being heard (`REC-15`).

## Acceptance

- Arabic + Bengali on `[Surah 1]` plays Ayah 1 Arabic, Ayah 1 Bengali, Ayah 2 Arabic, Ayah 2 Bengali, etc.
- Arabic + a translation joining 2:26–27 plays Arabic 26, Arabic 27, then the translation once.
- With two translations, one joining 26–27 and one joining 27–28, the passage is 26–28 and each translation plays all of its audio for it.
- Surah 2 from the start plays Bismillah once; Surah 9 plays none; starting at 2:255 plays none.
- Disabling Arabic plays only the translations.
- Repeat passage ×3 plays the passage three times in all languages, then continues.
- A sleep timer that runs out mid-Ayah stops only after the passage has finished.
- Thirty minutes locked in a pocket on a named iPhone and Android model: no stall between languages or Ayahs, and lock-screen controls work.
- Dragging in Surah-seek mode lands on the start of a passage, first Language, offset 0.
- Dragging in within-ayah mode jumps inside the current file; what follows is unchanged.
- With sync on, moving from phone to laptop resumes at the phone's latest position. With sync off, nothing about listening reaches the server except the audio and text requests themselves.
- Blocking one audio file in a test shows the retry/skip choice; the Ayah is not skipped by itself.
- Setting the global player volume to 70% persists; the next playback starts at 70%.

## Open questions

- **OQ-20** **Biggest technical risk**: home-screen web apps on iPhone have a reported bug where the next track doesn't start in the background (WebKit 261858). Must be tested on a real iPhone before public launch; until then the player keeps its playback method swappable. If it can't be solved, decide between browser-only advice and a thin native wrapper (ADR).
- **OQ-8** Big seek over a whole playlist is hard to use when it holds many Surahs. Consider mapping it to the current Surah and using the item list for longer jumps.
- Several Ayahs of Arabic before their translation, as an option — asked for by users of other apps; v2.
- Crossfade between Ayahs / Languages — out of v1.
