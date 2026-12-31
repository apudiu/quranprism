# Contracts of v1

What several slices share. **It wins over every plan and brief.** Who needs it otherwise tells the coordinator, who changes it here
first. Requirement IDs point to `docs/prd/`. Attacked twice (`tasks/reviews/PLAN-1.md`); numbers such as (A3) name the finding that a rule cures.

## 1. One rule decides what a listener may get

A Surah of a Reciter is **offered** if, at this moment, all of this is true (`SRC-1`, `SRC-4`, `SRC-6`, `SRC-10`, `TRA-6`, `TRA-7`, `REC-6`, `REC-8`):

1. The Reciter is `published` and not disabled. For a translation, its Edition is `published`, the Edition and its Translator are not disabled, and `reciter_surah.text_version_id` names a published text version.
2. **Every** Source involved is approved: that of the Reciter, and that of the Edition, which may be another one (A8).
3. Each use is covered by some permission record that is in force today and not withdrawn, and whose scope holds this Edition or Reciter: `text_display` from the Edition's Source; `audio_hosting` and
   `storage` for hosted, `audio_streaming` for streamed audio from the Reciter's Source; `recording` from the Edition's Source if we commissioned the recording. Several records may cover the uses together.
   A record may say `only_while_text_is_latest` (S15): then the text version must be the newest one that passed the import check, or have the same words in this Surah.
4. A human-voice confirmation for the Reciter exists; if we commissioned it, also a listening check of this Surah by somebody who is not the narrator (`SRC-15`).
5. `reciter_surah.state = 'published'`, which the server only sets on full coverage (section 4) and a cleared audio check (`ADM-20`).

This is written **once**, in the SQL view `offered_recitation(reciter_id, surah_id, text_version_id, selectable, is_demo)`. Every public read, the validation of playlists, sharing, counts, search, the site map and the Sources page join it. No other query
decides it again. `selectable` is false when the Language is disabled: then it leaves lists and new choices, and playlists that have it go on (`ADM-2`, A12).

**Countries** (`SRC-8`). One SQL function beside the view, `blocked_in(reciter_id, country)`, says whether something is blocked there: a row in `country_block` for the Reciter, its Edition or its Source, or a use that no record in force covers in that country. **"Country block" means both, everywhere in this file.** The country comes from the header that the proxy in front sets (`COUNTRY_HEADER`) and is neither stored nor logged; the web
server hands it on when it asks the API for a page. When it is unknown, everything that has any block counts as blocked. A blocked Reciter or Edition stays in lists with `blocked: true`; its text or audio answers 451 `blocked_in_country`.

**How fast.** The API decides anew for each request; answers may live 60 seconds in caches (section 7); files leave the public bucket by a job that also empties the CDN for them. What is withdrawn is gone **within five minutes**, and tests hold the API to
"at once" (A10).

**Demo** (`SRC-16` to `SRC-19`, A9). `CATALOG_MODE` is `public` (default) or `demo`, for the whole installation. It is also in the one-row table `installation`, written by the first migration run from the environment; a program whose environment differs refuses to start.
The view reads it there. In `demo`, a row in state `demo` counts as `published`. Points 3 and 4 are skipped only for what is in state `demo` itself: `text_display` if the Edition is, the audio uses and the voice if the Reciter is. A Source that declined or was withdrawn is out in both modes. In `public`, nothing in state `demo` leaves the admin routes. A demo installation answers nothing
but `/v1/demo/enter`, health, `/v1/auth/…`, `/v1/me` and the admin routes without a valid demo cookie; its CORS names the asking origin of the list and allows credentials, instead of `*`; all its answers are `private, no-store` with `X-Robots-Tag: noindex`; its audio stays in the private bucket and gets signed addresses that end after six hours; it takes no donations.

## 2. Identity

- Surah: 1–114. Ayah: 1–n in its Surah, and `ordinal` 1–6236 in the whole, used only for ranges and sorting. Ayah **0** of a Surah is its Bismillah as an item of its own (`CON-5`); it exists only for audio, and never for Surah 1 and 9.
- Everything else has a uuid. Languages have their BCP 47 `tag`; Reciters, Sources and Editions a unique, lasting `slug` (`al-husary-murattal`). Addresses that people share carry tags and slugs, never uuids.
- Text is UTF-8 as received. A fingerprint is SHA-256 in lower-case hex over those bytes.

## 3. Tables, by the module that owns them

The names below are those of the things; tables in the database are plural like the ones we have (`users`, so `surahs`, `text_versions`), and tables that link two things are singular (`group_user`).
Only the owner writes. Others read through the owner's Go interface, or join in SQL where a list needs it.

| Module (`internal/modules/…`) | Tables |
|---|---|
| `content` | `surah` (with its own Bismillah text), `surah_meaning`, `ayah`, `sajdah_note`, `arabic_source` |
| `catalog` | `language`, `source`, `permission_record`, `permission_scope`, `translator`, `edition`, `country_block`, `text_version`, `segment`, `import_check`, `installation` |
| `recitation` | `reciter`, `voice_confirmation`, `listening_check`, `audio_upload`, `audio_file`, `public_file`, `reciter_surah`, `audio_check`, the view `offered_recitation`, `play_count` |
| `listen` | none: public reads over the three above |
| `playlist` | `playlist`, `playlist_item`, `playlist_language`, `playlist_reciter`, `playlist_recipient`, `playlist_link` |
| `bookmark` | `bookmark`, `bookmark_category`, `bookmark_category_link` |
| `listening` | `resume_position`, `listening_event`, and the choice on the user |
| `notify` | `notification`, `notification_preference`, `notification_email` |
| `site` | `report`, `change_note` (`SRC-13`), `sponsor` (`FUN-3`), `site_switch` (public links as a whole, S14) |
| `privacy` | `data_export`, the 30 days of a deletion; `consents` exists already |
| `demo` | `demo_link` |

Insert-only, enforced by a trigger that refuses UPDATE and DELETE: `ayah`, `text_version` (without its state), `segment`, `audio_file` (without `is_current` and `superseded_at`), `audit_log`. A new Tanzil release comes by a migration that says so.
**One way past it** (A11): `qp source:purge`, and the same as an admin action with its own permission `source:purge`. It takes a Source that declined or whose terms ended, deletes its texts, files, originals and copies in both buckets, keeps the names and one audit row, and tells the owners of playlists. Reciters bound to its Editions go with it, whoever recorded them. Owner: C3 for the texts, C5 adds the audio.
Exclusion constraints over uuid and integer columns need the extension `btree_gist`.

## 4. Text and audio belong together (ADR 0002)

**Segment**: `text_version_id, surah_id, ayah_from, ayah_to, raw, notes_raw, runs, notes, spoken, raw_sha256, spoken_sha256, spoken_without_added_sha256`. An exclusion constraint forbids overlap. `raw_sha256` covers `raw` and `notes_raw`, both as received.

- `runs` is a list of `{k, s}` with `k` = `text` | `added` | `note` | `label`. **The `s` of all runs in a row is exactly `raw`**, brackets included; import and a scheduled job check it. `added` are the translator's own words in brackets, `note` a marker such as `[1]`, `label` a printed verse number. `notes` is a list of `{marker, text}`, taken from `notes_raw`.
- `spoken` is `raw` without `note` and `label` runs and without the bracket signs themselves, runs of white space as one blank, ends trimmed. The second fingerprint is over the same without the `added` runs.
- Whether `[2]` is a marker or an added word is decided by the notes: a marker is a number with a note of that number. What stays unclear is a finding that an admin answers; never a guess. Two neighbours with the same text are a finding too: it shows the Arabic of both and has no answer filled in, since some are truly equal (94:5 and 94:6).

**What a Reciter reads** (`REC-14`): `reads_added` (yes or no), `reads_notes` (no; yes only if stated). A Reciter's **fingerprint of a segment** is `spoken_sha256` if they read the added words, else `spoken_without_added_sha256` (A6). For one who `reads_notes`, where something is read and the segment has notes, it is `sha256(<that fingerprint> || 0x00 || notes_raw)` (S87), so a changed note is a changed text for them and the recording does not move by itself. The database function `reciter_passages` computes it, and nothing else does. The policy cannot change once a Surah was published; a change before that discards the uploads.

**Audio file**: `reciter_id, surah_id, ayah_from, ayah_to, kind (hosted|streamed), object_key | url, sha256, bytes, duration_ms, loudness_lufs, true_peak_db, text_sha256, read_from, evidence, is_current`.

- `text_sha256` is the Reciter's fingerprint of the segment that was read; for Arabic the fingerprint of the Ayah.
- **Nobody may assume which text was read** (A2). An upload names the text version it was read from (`read_from`) and how we know (`evidence`: the publisher's statement, our own recording, or a comparison by listening). An import from a publisher that says neither is allowed only for Surahs whose fingerprints are equal in every version that may have been in force on the day of the recording and in every later one; of versions released on one day all count. If that day is unknown or one of the versions cannot be had, also because it was refused here, the Surah is refused; the answer names it.
- An upload is first a row in `audio_upload`; the worker measures it, and only then writes `audio_file` (it is insert-only).
- **Current** is one file for each (Reciter, Surah, range, `text_sha256`), so that recordings of two text versions live beside each other while a new one is being made (A1).

**Coverage** of (Reciter, Surah, text version) holds if each segment of that version has a current file with the same range and the same `text_sha256`, and the segments cover 1–n without a gap. For Arabic: one file for each Ayah. It is computed by the server after every change, in one place, in the same transaction, for the version that is served.

**Moving on** (`TRA-15`): `reciter_surah.text_version_id` alone says which version is served. It changes only for a whole Surah, by an admin, and only if coverage holds for the new one and its audio check is cleared. The table `public_file` says what may lie in the public bucket: what is served now without an end, what was replaced or left behind by a move with `public_until` 24 hours later. **That grace holds only while this Reciter's Surah is offered**; when it is not, all of it goes at once (A4).

**Bismillah** (`REC-18`, `PB-21`, A3). `reciter_surah.bismillah` is `separate` (standard) or `inside_first_ayah`, for each Surah by itself, since one recording may do both. `inside_first_ayah`: the player gets nothing. `separate`: the Reciter's own file for ayah 0 if it passed the audio check, else their 1:1 if (Reciter, Surah 1) is offered; else nothing.
For a translation, both need a segment that is exactly 1:1 in the same text version, or there is no text to show: then nothing. The audio check asks a person to listen to the first Ayah of each Surah for this. The Arabic text of a Surah's Bismillah is that Surah's own from Tanzil, which writes it differently before 95 and 97; the checksum test puts it back in front of Ayah 1.

**Streamed files** (A7): changed at the source, or missing there, the weekly check sets the Surah to `withdrawn` itself and tells staff. Missing means 404 or 410, or no answer on three days in a row; an outage of the source withdraws nothing. Their bytes are never kept.

## 5. What a player gets

`GET /v1/reciters/{slug}/surahs/{surah}` answers audio **and** text together, so that they cannot differ:

```
{ reciter: {slug, name|null, language, style, translator, edition, publisher, credit, reads_added},
  surah, text_version: {id, version, sha256} | null, version,   // version: changes whenever anything here does
  bismillah: Track | null,
  tracks: [Track] }                    // in order, covering 1..n exactly once
Track = { ayah_from, ayah_to, duration_ms, loudness_lufs, true_peak_db, url,
          text: {runs, notes} | null } // null for Arabic, whose text is GET /v1/surahs/{n}/ayahs
```

- **One answer for a whole Surah.** The player keeps the answer it began a Surah with until it leaves the Surah. When a file cannot be loaded after the retries (a page does not learn why), it asks again: the same address again, then retry or skip (`PB-31`); a new address and the same `text_version`, it goes on with that; another version, it says so, leaves that layer out for the rest of the Surah and offers to start the Surah anew. Two versions never sound in one Surah.
- **Translation text on a page comes only from this answer** (A5). Pages from the server hold Arabic, names and numbers.
- When `reads_added` is false, the words in brackets are shown and marked as not read.

`packages/player` works on this shape and on nothing else from the API. A **setup** is the same shape for quick listen, playlists and links:

```
{ items: [{surah_from, ayah_from, surah_to, ayah_to}],
  layers: [{language, volume_pct}],           // Arabic first if there; each language once
  reciters: { "<surah>": { "<language>": "<reciter slug>" } },
  pause_language_ms, pause_passage_ms }       // 0..10000, 500
```

A shared address of a Surah carries `?v=ar.al-husary-murattal,en.rowwad-…` (order = order of layers) and, for a range, `&to=7`.

**Position** (`PB-11`): `{item_index, surah, ayah, language, reciter, offset_ms, passage_from, passage_to, updated_at}`. `reciter` is the slug: without it `PB-12` cannot see that another voice reads there now, and the offset would land in the middle of a strange file. When it differs or is missing, playback starts at the beginning of the passage.
`passage_from` and `passage_to` are the Ayahs of the passage it was taken in: if the passage that holds the Ayah now is another one (a joined translation came or went), playback starts at `passage_from`, the first Ayah of the old passage, since the translations of its earlier Ayahs may never have been heard (S70). The server stores both and checks only `1 <= passage_from <= ayah <= passage_to <= ` the Ayahs of the Surah.

**Items that meet inside a joined passage**: each is extended by itself (`PB-20`), so the passage is heard in both, and the player says so at each. So: every Ayah exactly once for each layer **and item** (S45). The long seek covers the Surah that is playing (S8).

**Loudness** (`PB-28`): the target is −20 LUFS, reached only by turning down: gain = min(0 dB, −20 − loudness). Files that are quieter than that stay as they are and are a finding of the audio check. On top come `volume_pct` and the listener's volume. An iPhone does not let a page set the volume of an audio
element (A15): there the output says `canSetVolume: false`, the volume controls are not shown, and nothing is evened out, until the test on a real iPhone (`OQ-20`) allows another way. The public bucket answers with CORS `*`, so that this way stays open.

## 6. Between the Go modules

- **Transactions.** `db.InTx` hands out one value with the queries and the `pgx.Tx`, which River's `InsertTx` needs. C1 changes this once, for everybody.
- **Personal data.** Every module with data about a user provides, through the fx group `personal_data`, `Export(ctx, userID) (name, any, error)` and `Erase(ctx, tx, userID) error`. A test lists all foreign keys to `users` and fails on a table that nobody claims. **What has no key is listed here** (A13): `login_attempts` (address), `email_change` and token tables, archives of exports in the private
  bucket, the arguments of jobs (ids only, never names or addresses), `demo_link.label`, the consents, `notifications.actors` (ids without a key). The package is `internal/personal`; the row in `users` is deleted, and comes last. Whoever adds such a place adds it to this list.
- **Names of people are never copied**: `notification.actors`, the audit log and reports hold ids, and the name is looked up when read. A deleted person is null, and the page says "a former user".
- **Notifications.** `notify.Send(ctx, tx, Event{Type, Recipient, Actor *uuid, EntityType, EntityID, Data})` writes the row by the rule of `NOT-4` and queues the email in the caller's transaction. Types are those of `NOT-10`. To oneself: dropped.
- **Withdrawal** (`PL-21`). The package `catalog` defines `type Withdrawals interface { Check(ctx, tx) error }`; whoever changes something that could end an offer (Source, permission, block, Edition, Reciter, Surah) calls it in the same transaction. Until U4 it does nothing; U4 provides the real one: it queues one job (many calls, one job) that compares the playlists with the view and tells each owner once.
  The daily job for permissions that ran out is the same one.
- **Jobs** are River jobs, put into the queue in the transaction that needs them, safe to run twice. Periodic jobs: one list, given to every process that starts a River client, because only the elected leader queues them and any client can be elected. NATS carries only what every process has to hear (emptying caches). Browsers ask for the number of unread notifications on focus and every 60 seconds; no socket in v1.
- **Audit.** Every admin change calls the audit service in its transaction. Names as the code has them: `reciter.publish`. A bulk upload writes one row with counts.
- **Files.** `platform/storage` speaks S3 to two buckets. `private` holds originals, permission documents, all hosted audio ever added, exports. `public` holds what is offered now and what section 4 allows for 24 hours, under `audio/<reciter id>/<sha256>.mp3`. Copying to and removing from `public` is a job that brings the bucket in line with the database, not a list of steps.
- **Media.** `platform/media` runs `ffmpeg`/`ffprobe` with a time limit, in the worker only, on a file with a name we chose. It measures and never writes changed audio.
- **Playlists of a disabled or deleted owner** are not there for anybody else (`accounts.md`).

## 7. Routes

- Public: `/v1/surahs…`, `/v1/juz`, `/v1/languages`, `/v1/reciters…`, `/v1/search`, `/v1/sources`, `/v1/changes`, `/v1/sponsors`, `/v1/links/{token}`, `POST /v1/reports`, `POST /v1/plays`. No sign-in, an `ETag`, `Access-Control-Allow-Origin: *` without credentials, no `Vary` that a CDN would have to know. The language of texts is a part of the address (`?lang=fr`), never a header.
- Caching: Arabic text `public, max-age=3600`, so that a fault that the check finds is not served on for a day; everything about the catalog `public, max-age=60`, without `stale-while-revalidate`. An answer that holds anything with a country block is `private, no-store` **for everybody**, not only where it is blocked. Links by token are `private`. A page that the web server makes from a `private` answer is itself `private, no-store`.
- The caller's own: `/v1/me/…` (`playlists`, `shared`, `bookmarks`, `bookmark-categories`, `positions`, `history`, `notifications`, `notification-preferences`, `consents`, `data-export`, `deletion`).
- Staff: `/v1/admin/…`, each with the permission that `admin.md` names; for what it does not name: `source:purge`, `change_note:write`, `sponsor:write`, `demo_link:write`, `site:switch`.
- Somebody else's thing answers as if it did not exist (404), except a playlist opened by its address, which `sharing.md` wants as 403 `no_access`; it says so for every unknown playlist as well, so that nobody learns which exist.
- Codes are lower case with underscores, as the API has them already (the capitals in the PRD mean the same code): `coverage_incomplete`, `permission_missing`, `voice_not_confirmed`, `granularity_mismatch`, `arabic_not_first`, `reciter_missing` (with the cells in `details`), `link_revoked` (410), `link_disabled` (410), `consent_needed`, `blocked_in_country`, `email_not_verified`.
- Offset pages (`pagination`) for lists of staff; cursors (`updated_at`/`created_at` with the id, opaque) for notifications, bookmarks and history.
- **Logs** (`PRV-16`): a request that names a Surah, an Ayah, a Reciter or a search is logged without the address of who asked. C7 for the API, I1 for the bucket, the CDN and the web server.
- **Positions and history** are refused in the same transaction that reads the listener's choice: once sync is off, a late write of a second device is not stored.

## 8. The web

- Addresses begin with the UI language: `/en`, `/fr`, `/zh-Hans`, `/fa`, `/bn`. An address without one leads on by the remembered choice, then the browser, then English. `/p/<token>`, `/privacy`, `/terms`, `/verify-email`, `/reset-password` and `/confirm-email-change` work without one.
- `…/surah/2`, `…/surah/2/255`, `…/juz/30`, `…/search`, `…/playlists`, `…/playlists/<id>`, `…/p/<token>`, `…/shared`, `…/bookmarks`, `…/notifications`, `…/history`, `…/settings`, `…/sign-in`, `…/sign-up`, `…/sources`, `…/reciters/<slug>`, `…/donate`, `…/sponsors`, `…/privacy`, `…/terms`.
- Public pages are rendered on the server without knowing who asks: one page for everybody, so that it can be cached. What belongs to a person, and every translation text, is filled in by the browser.
- **The player lives outside the router** and is made once. No page change, sign-in, change of the UI language or error of a page stops it. The one exception is the session of somebody else in the same browser, which loads the page anew.
- On the device, under `qp.web.…`: the setup, the position of quick listen and of each playlist, volume, UI language, theme, text shown or hidden. A guest's data stay when they sign up (`ACC-11`).
- Playback in `packages/player`: `core` (pure: setup and tracks in, passages, timeline and states out) and an `AudioOutput` interface; the web app brings the outputs. No other place starts sound.
- `media-src` of the CSP names our bucket and the hosts of approved streamed Sources, from the environment; the privacy page names the same (for al-Husary the files come from `mirrors.quranicaudio.com`).
- In a demo installation the web app shows an entry page for the link, "Demo, permission pending" on every page, credits, and no donations.

## 9. Words

UI texts are in `apps/*/src/**/*.<lang>.ts` dictionaries with the same keys in all five languages; a test compares keys and placeholders. `docs/i18n-review.md` says per language and area who has reviewed them. The meaning of a Surah's name is UI text too (`surah_meaning`, with a `reviewed` mark).
