# The plan of v1

Slices of T-004 in lanes, with what each has to prove. Shared shapes and rules: [V1-CONTRACTS.md](./V1-CONTRACTS.md). The requirements themselves are in
`docs/prd/`; a slice reads the files named in its row in full, and every requirement without `_(v2)_` in them is its business unless another row takes it.
**Review**: F = full, L = light, as `docs/REVIEWS.md` says.

## Lanes

At most three agents work at once, reviewers included. Lanes that touch different files run side by side; slices of one lane do not.

### C · Quran and catalog (API)

| Slice | What | Reads | Review |
|---|---|---|---|
| C1 | **The Quran text.** The Tanzil file (Uthmani 1.1, with pause and sajdah marks) and its data file (Juz, Hizb quarters, sajdah, names, order) embedded unchanged with notices; `qp content:ingest`, also run by `migrate`; checksum over the 6,236 lines pinned in code; Bismillah split off; tables of `content`; meanings of the names in five languages, marked not reviewed; sajdah with the schools that differ. Public routes for Surahs, Ayahs, Juz. River workers and the cron process made real, with the first job: check all fingerprints daily, alert staff (log and an audit row), and make the check a step of readiness | `content.md`, `compliance.md`, ADR 0002 | F |
| C2 | **Files and media.** `platform/storage` (S3, two buckets, streams, sizes), an S3 server for development in compose, `platform/media` (ffmpeg: duration from decoded samples, loudness, true peak, silence, clipping, abrupt end), worker and cron in compose, an image for the worker with ffmpeg | ADR 0002, contracts 6 | F |
| C3 | **Sources and languages.** Languages, Sources with approval and reason, permission records with scope and document, those that end within 60 days, country blocks, Translators, Editions; audit; permissions | `sources.md`, `translation.md`, `admin.md` | F |
| C4 | **Text import.** Reading the publisher's file (QuranEnc CSV and XML; a plain CSV of ours for others), the import check with findings to be answered, joined Ayahs, rebuild byte for byte, publishing, comparison of two versions with the recordings that it affects | `translation.md`, `admin.md`, research note `tasks/plans/notes/text-integrity.md` | F |
| C5 | **Reciters and audio.** Reciters, voice confirmation, upload of one file and of a zip for a Surah, measuring in the worker, coverage, audio check and its clearing, publish and withdraw, the view `offered_recitation`, move to a new text version, the public bucket kept in line | `recitation.md`, `admin.md`, `sources.md` | F |
| C6 | **Streamed recitations and the demo.** A client for the Quran Foundation API (credentials from the environment, off without them), registering a recitation, the weekly check, demo mode with access links, `qp demo:load` that fetches a few Surahs of the four QuranEnc languages for a private demo, and in development a reciter of test tones that is labelled as such and refused outside `APP_ENV=dev` | `sources.md` (`SRC-16` to `SRC-19`), `recitation.md` | F |
| C7 | **What listeners read.** Languages, Reciters, Surahs of a Reciter, the answer for the player, default Reciters, search, the Sources page, the public change log, countries, caching, play counts without a person | `listening.md`, `recitation.md`, `sources.md`, `privacy.md` | F |

### U · Listeners' things (API)

| Slice | What | Reads | Review |
|---|---|---|---|
| U1 | **Personal data as a contract.** The fx group, consents, listening-data choice, positions (last write wins, time of the server, throttle), history with totals and streaks, clearing, deletion within 24 hours of a lower choice | `privacy.md`, `playback.md` | F |
| U2 | **Bookmarks and categories** | `bookmarks.md` | F |
| U3 | **Notifications.** Coalescing under load, preferences, email in five languages with a throttle and one-click unsubscribe (RFC 8058) | `notifications.md`, `localization.md` | F |
| U4 | **Playlists.** Needs C5's view. Both granularities, stack, cells, defaults that spread, summary, sync, validation, unavailable cells | `playlists.md` | F |
| U5 | **Sharing.** Recipients without telling who has an account, links, the public view, disabling | `sharing.md` | F |
| U6 | **Reports**, one queue, actions, the reason to the owner | `sources.md`, `admin.md`, `compliance.md` | F |
| U7 | **Export and deletion.** Archive, link by mail, 30 days, cancelling by signing in, the erasing job, the test over all foreign keys | `privacy.md`, `accounts.md` | F |

### P · The player (`packages/player`, no server and no page needed)

| Slice | What | Reads | Review |
|---|---|---|---|
| P1 | **Core.** Passages from any number of layers, extension to whole passages, Bismillah, pauses, timeline, both seek modes, four repeat states, sleep timer, position and resume, failing and missing layers, gains; as a pure state machine with tests from random setups (properties: every Ayah once per layer, nothing cut, never two sounds) | `playback.md`, contracts 5 and 8 | F |
| P2 | **Outputs for the browser.** One audio element kept alive through the queue, the next file loaded ahead, silence without a timer that the browser stops in the background, Media Session, retries, the volume per file; tested in Chrome and WebKit with test tones | `playback.md`, research on WebKit | F |

### W · The web app

| Slice | What | Review |
|---|---|---|
| F-web | The app made from the public site of the reference: rendered on the server, five UI languages with addresses, right to left, fonts, CSP, caching, theme, install as an app | F |
| W1 | Home, Surahs, Juz, search, the page of a Surah and an Ayah, reciters | L |
| W2 | Quick listen, player bar, full player, text of the passage, repeat, sleep timer, saved setup, shared address | F |
| W3 | Sign-up, sign-in, verification, reset, settings, consents, export, deletion, carrying a guest's data over | F |
| W4 | Playlists and their editor, save as playlist | L |
| W5 | Bookmarks, sharing, notifications, history, reports | F |
| W6 | Sources, reciter detail, donate, sponsors, privacy, terms, "not found", site map, `hreflang`, offline page | L |
| W7 | All texts in five languages; layout in each; a check with a screen reader's tree and axe | L |

### A · The admin app

| Slice | What | Review |
|---|---|---|
| F-admin | Frame, sign-in, `/design`, groups, users, audit log | F |
| A1 | Languages, Sources, permissions, documents, Translators, Editions, blocks | L |
| A2 | Text import with findings, comparison, publishing | F |
| A3 | Reciters, upload of a Surah, listening and clearing, coverage, publishing, streamed ones, demo links | F |
| A4 | Reports, sponsors' names, start page with what waits | L |

### I · Running it

| Slice | What | Review |
|---|---|---|
| I1 | Production images for api, worker, web, admin; CI; a full `make up` with content to listen to; manifests for Kubernetes that pass a check, nothing deployed | L |
| I2 | Journeys in Chrome and WebKit over the whole product; page weights; start within 3 s at 1.5 Mbit/s (`LSN-15`) | L |

## Order

1. F-kit, F-admin, F-api, one after the other into the trunk as they pass review.
2. C1 and P1, which need only F-api's first slices or nothing; F-web once F-kit is in.
3. C2, C3, C4, C5 in a row (they stand on each other); beside them U1, U2, U3, and P2.
4. C6, C7; U4, U5; W1, W2 when C7 is in; A1 after C3, A2 after C4, A3 after C5.
5. U6, U7; W3 to W6; A4.
6. W7, I1, I2, the walk through all roles, the review of the whole branch.

## What can go wrong, worst first

- **A listener hears a text other than the one shown, or a mix of two translations.** Contracts 4 and 5; property tests in C5 and P1; the walk at the end compares text and file.
- **Something without permission is public.** One view decides (contracts 1); each of its five points has a test that breaks it; demo is a setting of the installation.
- **Arabic text altered.** Pinned checksum at build, ingest, daily; served from the table as it is.
- **Somebody sees another listener's data, or data stays after deletion.** Reviews with a second account; the test over foreign keys.
- **Playback stops with a locked phone.** P2 keeps one element and no timers; the final proof needs an iPhone (`OQ-20`).
- **The import guesses.** Every unclear bracket is a finding for a person.

## Test content

Real Tanzil text everywhere. Audio in tests is made by ffmpeg as tones, whose pitch tells language and Ayah, so that a test can hear what is played. Nothing in the repository sounds like, or is presented as, a
recitation. Translations in tests are short made-up words, never the Quran's text with changed wording.
