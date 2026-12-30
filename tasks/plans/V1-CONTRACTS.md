# Contracts of v1

What several slices share. **It wins over every plan and brief.** Who needs it otherwise tells the coordinator, who changes it here
first. Requirement IDs point to `docs/prd/`.

## 1. One rule decides what a listener may get

A Surah of a Reciter is **offered** if, at this moment, all of this is true (`SRC-1`, `SRC-4`, `SRC-6`, `SRC-10`, `TRA-6`, `TRA-7`, `REC-6`, `REC-8`, `ADM-2`):

1. the Reciter is `published` and not disabled; its Language is not disabled; its Source is approved;
2. a permission record of that Source is in force today, not withdrawn, applies to this Reciter (and Edition), and covers what we do: `audio_hosting`
   and `storage` for hosted audio, `audio_streaming` for streamed audio, and `text_display` for the Edition; `recording` too if we commissioned it;
3. a human-voice confirmation for the Reciter exists;
4. for translations, the Edition is published and the Translator not disabled, and `reciter_surah.text_version_id` names a published text version;
5. `reciter_surah.state = 'published'`, which the server only sets on full coverage (section 4) and a cleared audio check (`ADM-20`).

This is written **once**, in the SQL view `offered_recitation(reciter_id, surah_id, text_version_id)`. Every public read, the validation of
playlists, sharing, counts, search and the Sources page join it. No other query decides it again. What is withdrawn is gone at once and
not after a job has run.

**Demo.** `CATALOG_MODE` is `public` (default) or `demo`, a setting of the whole installation and never of a request. In `demo`, state `demo` counts as `published`, and
points 2 and 3 are not asked; all other points are. In `public`, nothing in state `demo` ever leaves the admin routes. A demo installation answers nothing but
`/v1/demo/enter`, health and the admin routes without a valid demo cookie (`SRC-16` to `SRC-19`). It sends `X-Robots-Tag: noindex` and takes no donations.

**Countries** (`SRC-8`). The country comes from the header that the proxy in front sets (`COUNTRY_HEADER`, empty in development) and is not stored or logged.
A blocked Reciter or Edition stays in lists with `blocked: true`; asking for its text or audio answers 451 `blocked_in_country`. Answers that depend on
the country are `private`; all others may be cached (section 7).

## 2. Identity

- Surah: 1–114. Ayah: 1–n in its Surah, and `ordinal` 1–6236 in the whole, used only for ranges and sorting. Ayah **0** of a Surah is its Bismillah as an item of
  its own (`CON-5`); it exists only for audio, and never for Surah 1 and 9.
- Everything else has a uuid. Languages have their BCP 47 `tag`, Reciters a unique, lasting `slug` (`al-husary-murattal`), Sources and Editions too. Addresses that people share carry
  tags and slugs, never uuids.
- Text is UTF-8 as received. A fingerprint is SHA-256 in lower-case hex over those bytes.

## 3. Tables, by the module that owns them

Only the owner writes. Others read through the owner's Go interface, or join in SQL where a list needs it.

| Module (`internal/modules/…`) | Tables |
|---|---|
| `content` | `surah`, `surah_meaning`, `ayah`, `sajdah_note`, `arabic_source` |
| `catalog` | `language`, `source`, `permission_record`, `permission_scope`, `translator`, `edition`, `country_block`, `text_version`, `segment`, `import_check` |
| `recitation` | `reciter`, `voice_confirmation`, `audio_file`, `reciter_surah`, `audio_check`, the view `offered_recitation`, `play_count`, `change_note` |
| `listen` | none: public reads over the three above |
| `playlist` | `playlist`, `playlist_item`, `playlist_language`, `playlist_reciter`, `playlist_recipient`, `playlist_link` |
| `bookmark` | `bookmark`, `bookmark_category`, `bookmark_category_link` |
| `listening` | `resume_position`, `listening_event`, and `users.listening_data` |
| `notify` | `notification`, `notification_preference`, `notification_email` |
| `report` | `report` |
| `privacy` | `consent`, `data_export`, and the 30 days of a deletion |
| `demo` | `demo_link` |

Insert-only, enforced by a trigger that refuses UPDATE and DELETE: `ayah`, `text_version` (without its state columns), `segment`, `audio_file` (without `is_current` and
`superseded_at`), `audit_log`. A new Tanzil release comes by a migration that says so.

## 4. Text and audio belong together (ADR 0002)

**Segment**: `text_version_id, surah_id, ayah_from, ayah_to, raw, runs, notes, spoken, raw_sha256, spoken_sha256`. An exclusion constraint forbids overlap.

- `runs` is a list of `{k, s}` with `k` = `text` | `added` | `note` | `label`. **The `s` of all runs in a row is exactly `raw`**, brackets included; import and a scheduled job check it.
  `added` are the translator's own words in brackets, `note` a marker such as `[1]`, `label` a printed verse number. `notes` is a list of `{marker, text}`, exactly as received.
- `spoken` is `raw` without `note` and `label` runs and without the bracket signs themselves, runs of white space as one blank, ends trimmed. The words in brackets are always in it. A change in
  added words counts as a change of the text, also for a narrator who does not read them: the careful side.
- Whether `[2]` is a marker or an added word is decided by the notes: a marker is a number with a note of that number. What stays unclear is a finding that an admin answers; never a guess.

**Audio file**: `reciter_id, surah_id, ayah_from, ayah_to, kind (hosted|streamed), object_key | url, sha256, bytes, duration_ms, loudness_lufs, true_peak_db, spoken_sha256, is_current`. For Arabic, `spoken_sha256` is the fingerprint of the
Ayah and the range is one Ayah. For ayah 0 of an Arabic Reciter it is the one of 1:1; of a translation that of the segment for 1:1.

**Coverage** of (Reciter, Surah, text version) holds if the current files and the segments pair up one to one, with the same range and the same
`spoken_sha256`, and cover 1–n without a gap. For Arabic: one file for each Ayah. It is computed by the server after every change, in one place, in the same transaction.

**Moving on** (`TRA-15`): a Surah moves to another text version only as a whole, by an admin, and only if coverage holds for the new one. A replaced file that is current leaves the public
store after the change is committed.

## 5. What a player gets

`GET /v1/reciters/{slug}/surahs/{surah}` answers audio **and** text together, so that they cannot differ:

```
{ reciter: {slug, name|null, language, style, translator, edition, publisher, text_version, credit},
  surah, version,                      // version: changes whenever anything in this answer does
  bismillah: Track | null,             // ayah 0, or 1:1 of the same Reciter (REC-18); null for 1 and 9, and if there is neither
  tracks: [Track] }                    // in order, covering 1..n exactly once
Track = { ayah_from, ayah_to, duration_ms, loudness_lufs, true_peak_db, url,
          text: {runs, notes} | null } // null for Arabic, whose text is GET /v1/surahs/{n}/ayahs
```

`packages/player` works on this shape and on nothing else from the API. A **setup** is the same shape for quick listen, playlists and links:

```
{ items: [{surah_from, ayah_from, surah_to, ayah_to}],
  layers: [{language, volume_pct}],           // Arabic first if there; each language once
  reciters: { "<surah>": { "<language>": "<reciter slug>" } },
  pause_language_ms, pause_passage_ms }       // 0..10000, 500
```

A shared address of a Surah carries `?v=ar.al-husary-murattal,en.rowwad-…` (order = order of layers) and, for a range, `&to=7`.

**Position** (`PB-11`): `{item_index, surah, ayah, language, offset_ms, updated_at}`.

## 6. Between the Go modules

- **Personal data.** Every module with a table that names a user provides, through the fx group `personal_data`, `Export(ctx, userID) (name, any, error)` and `Erase(ctx, tx, userID) error`. A test lists all foreign keys to `users` in the
  database and fails on a table that nobody claims.
- **Notifications.** `notify.Send(ctx, tx, Event{Type, Recipient, Actor *uuid, EntityType, EntityID, Data})` writes the row by the rule of `NOT-4` and queues the email in the caller's transaction. Types are those of `NOT-10`. To oneself: dropped.
- **Withdrawal.** Whoever makes something no longer offered calls `recitation.Withdrawn(ctx, tx, reciterID, surahIDs)` in the same transaction: it queues one job that finds the playlists and tells
  each owner once (`PL-21`). A daily job does the same for permissions that ran out.
- **Jobs** are River jobs, put into the queue in the transaction that needs them, safe to run twice. Times by the clock are River periodic jobs of `serve:cron`. NATS carries only what every
  process has to hear (emptying caches). Browsers ask for the number of unread notifications on focus and every 60 seconds; no socket in v1.
- **Audit.** Every admin change calls the audit service in its transaction, with the names of `ADM-12` (`Reciter.publish`). A bulk upload writes one row with counts.
- **Files.** `platform/storage` speaks S3 to two buckets. `private` holds originals, permission documents, all audio ever added, exports. `public` holds only what is offered now, under
  `audio/<reciter id>/<sha256>.mp3`, and is what browsers read. Copying to and removing from `public` is a job that brings the bucket in line with the database, not a list of steps.
- **Media.** `platform/media` runs `ffmpeg`/`ffprobe` with a time limit, in the worker only, on a file with a name we chose. It measures and never writes changed audio.

## 7. Routes

- Public: `/v1/surahs…`, `/v1/juz`, `/v1/languages`, `/v1/reciters…`, `/v1/search`, `/v1/sources`, `/v1/changes`, `/v1/links/{token}`, `POST /v1/reports`, `POST /v1/plays`. No sign-in, an `ETag`, `Cache-Control: public, max-age=60, stale-while-revalidate=600` where the country
  does not matter. Limits per address on the two POSTs.
- The caller's own: `/v1/me/…` (`playlists`, `shared`, `bookmarks`, `bookmark-categories`, `positions`, `history`, `notifications`, `notification-preferences`, `consents`, `data-export`, `deletion`).
- Staff: `/v1/admin/…`, each with the permission that `admin.md` names.
- Somebody else's thing answers as if it did not exist (404), except a playlist opened by its address, which `sharing.md` wants as 403 `no_access`; it says so for every unknown playlist as well, so
  that nobody learns which exist.
- Codes are lower case with underscores, as the API has them already (the capitals in the PRD mean the same code): `coverage_incomplete`, `permission_missing`, `voice_not_confirmed`, `granularity_mismatch`, `arabic_not_first`, `reciter_missing` (with the cells in `details`), `link_revoked` (410), `link_disabled` (410), `consent_needed`, `blocked_in_country`, `email_not_verified`.
- Offset pages (`pagination`) for lists of staff; cursors (`updated_at`/`created_at` with the id, opaque) for notifications, bookmarks and history.

## 8. The web

- Addresses begin with the UI language: `/en`, `/fr`, `/zh-Hans`, `/fa`, `/bn`. An address without one leads on by the remembered choice, then the browser, then English. `/p/<token>`, `/privacy` and `/terms` work without one.
- `…/surah/2`, `…/surah/2/255`, `…/juz/30`, `…/search`, `…/playlists`, `…/playlists/<id>`, `…/p/<token>`, `…/shared`, `…/bookmarks`, `…/notifications`, `…/settings`, `…/sign-in`, `…/sign-up`, `…/sources`, `…/reciters/<slug>`, `…/donate`, `…/sponsors`, `…/privacy`, `…/terms`.
- Public pages are rendered on the server without knowing who asks: one page for everybody, so that it can be cached. What belongs to a person is filled in by the browser.
- **The player lives outside the router** and is made once. No page change, sign-in, change of the UI language or error of a page stops it.
- On the device, under `qp.web.…`: the setup, the position of quick listen and of each playlist, volume, UI language, theme, text shown or hidden. A guest's data stay when they sign up (`ACC-11`).
- Playback in `packages/player`: `core` (pure: setup and tracks in, passages, timeline and states out) and an `AudioOutput` interface; the web app brings the outputs. No other place starts sound.

## 9. Words

UI texts are in `apps/*/src/**/*.<lang>.ts` dictionaries with the same keys in all five languages; a test compares keys and placeholders. `docs/i18n-review.md` says per language and area who has reviewed them. The meaning of a Surah's name is UI text too
(`surah_meaning`, with a `reviewed` mark).
