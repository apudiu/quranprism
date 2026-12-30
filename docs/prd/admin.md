# PRD · Admin

Catalog management, source permissions, import checks, audio pipeline, problem reports, and audit log. Permission-gated via [acl.md](./acl.md).

Status: draft
Related: [sources.md](./sources.md), [content.md](./content.md), [translation.md](./translation.md), [recitation.md](./recitation.md), [acl.md](./acl.md)

## Requirements

### Catalog ops — Languages

- **ADM-1** — Create / update / disable Languages: name (native + English), BCP 47 tag, direction (LTR / RTL), default reciter (`LSN-3`). Arabic (`ar`) is seeded at migration time and cannot be deleted. Permissions: `language:create`, `language:update`, `language:disable`.
- **ADM-2** — Disabling a Language hides it from end users (Playlists referring to it continue to function for those that already include it; new selections of that Language are blocked).

### Catalog ops — Sources

- **ADM-16** — Create / update Sources and their permission records (`SRC-4`), human-voice confirmations (`SRC-6`), and country blocks (`SRC-8`). Permissions: `source:create`, `source:update`. Admin sees which permissions expire within 60 days.

### Catalog ops — Translators and Editions

- **ADM-3** — Create / update / disable Translators (name, language_id non-Arabic only, optional bio) and their Editions (`TRA-9`). Permissions: `translator:create`, `translator:update`, `translator:disable`.
- **ADM-4** — Text version state: `draft` → `published`. Only versions covering all 6,236 Ayahs exactly once may be published (`TRA-6`). Permission: `edition:publish`.
- **ADM-5** — Bulk import of translation text from the publisher's file. Each import creates a new text version (`TRA-10`); importing an identical file changes nothing. Permission: `edition:import_text`.
- **ADM-17** — **Import check** before a version can be published: every Ayah key present once, no blanks, suspected joined Ayahs flagged for confirmation, brackets and footnotes parsed and rebuilt to match the original, checksum stored. The result is kept with the version.
- **ADM-18** — **Version comparison**: importing a newer version shows each changed Ayah side by side, says whether the spoken text changed, and lists which recordings that affects (`TRA-14`, `TRA-15`).

### Catalog ops — Reciters

- **ADM-6** — Create / update / disable Reciters: name, language_id, source, edition (required for non-Arabic, forbidden for Arabic), riwayah and style (Arabic only), reading policy (`REC-14`). Permissions: `reciter:create`, `reciter:update`, `reciter:disable`.
- **ADM-7** — Reciter state: `draft` → `published`. Publish requires at least one Surah with complete coverage and everything in REC-8. Permission: `reciter:publish`.

### Audio upload pipeline

- **ADM-8** — Audio upload accepts an MP3 file plus `(reciter_id, surah, ayah_from, ayah_to)`. Server validates size (REC-11), MIME type and that the range matches a segment, then measures duration and loudness. Permission: `audio_file:upload`.
- **ADM-9** — Bulk upload for a full Surah: admin uploads a zip of `001.mp3, 002-003.mp3, …` named by Ayah or joined Ayahs; server validates the names cover the Surah exactly and processes each as ADM-8.
- **ADM-10** — Stored audio is never overwritten. Re-uploading adds a new file with a new address, makes it current, and keeps the old one privately (REC-10).
- **ADM-11** — A Reciter's Surah coverage transitions to `complete` automatically when every Ayah of that Surah is covered.
- **ADM-20** — **Audio check** before a Surah can be published: no identical files, no long silence or clipping, no file ending abruptly, and length plausible for its text. Anything unusual must be listened to and cleared by an admin.
- **ADM-21** — **Streamed reciters** (REC-16): admin registers the Source's recitation instead of uploading. A weekly job confirms every file still exists and is unchanged.

### Reports

- **ADM-19** — One queue for Ayah reports (`SRC-11`) and reported public links (`CMP-15`). Admin can resolve, dismiss, unpublish a Surah for a Reciter, or disable a link. The Owner of a disabled link is told why. Permissions: `report:view`, `report:resolve`.

### Audit log

- **ADM-12** — Every admin mutation writes an Audit Log row: `actor_user_id`, `action` (string, e.g. `Reciter.create`), `subject_type` + `subject_id`, `changes` (JSONB diff), `timestamp`. Append-only; no deletion.
- **ADM-13** — Audit log is browsable by any user holding `audit_log:view`.
- **ADM-14** — Audit log entries for sensitive subjects (Groups, Permissions, User memberships) are also written by the ACL flows ([acl.md](./acl.md) ACL-10). The schema is shared.

### Admin UI permissions

- **ADM-15** — The admin app (`apps/admin`) shows nav entries based on the user's effective permissions. A user without any admin permission sees nothing in the admin app and is redirected to the user web app.

## Rules / invariants

- All admin mutations require both authentication AND the specific permission for the action. No "is_admin" boolean shortcut.
- Catalog entities (Language, Source, Translator, Edition, Reciter) are soft-disabled, not deleted. Deletion would cascade to AudioFile / TranslationText; we don't lose source content.
- Text versions and audio files are never edited or overwritten, only superseded.
- Coverage transitions (`incomplete` → `complete`) for a Reciter's Surah are computed by the server on each upload/delete event, never trusted from clients.
- Audit log is append-only at the DB level (no UPDATE / DELETE grants on the table).

## Acceptance

- A user without `reciter:create` calling `POST /admin/reciters` gets 403.
- A user with `reciter:create` posting valid body succeeds; the Reciter is in `draft` state.
- Publishing a Reciter who covers Surahs 1–10 fully succeeds; publishing one with only Ayahs 1–6 of Surah 1 fails with a coverage error.
- Uploading audio for (Reciter X, Surah 1, Ayah 1) creates an AudioFile row with `duration_ms` extracted from the file.
- Re-uploading the same (Reciter X, Surah 1, Ayah 1) creates a second object; listeners get the new one and the old one is still in storage.
- Uploading a 6 MB MP3 returns 422 with a size error.
- Uploading audio for an invalid Ayah number for the Surah is rejected (e.g., Surah 1 only has 7 ayahs; uploading for Ayah 8 fails).
- Audit log shows a row for each create/update/disable; the `changes` JSONB contains the field diff.
- A user with `audit_log:view` browsing `/admin/audit-log` sees recent admin actions across the catalog.

## Open questions

- **OQ-2** Whether speech-to-text may be used internally to spot audio on the wrong Ayah. It would only raise a flag, never create or change audio, so `CMP-2` allows it; owner to confirm.
- Multi-file batch upload UX for translation text (CSV layout) — defer to engineering decision.
- Audio waveform preview in the admin UI before publish — UX polish; defer.
- Soft-delete vs soft-disable on Translator — current decision is disable only.
- Bulk import audit-log granularity (one row per item or one row per batch) — defer to engineering decision.
