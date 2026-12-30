# PRD · Sharing

Sending a playlist to a person or by link. **Only Playlists are shareable.** Bookmarks are personal-only.

v1 is deliberately small: send it, they listen. Comments, access requests and public profiles are v2.

Status: draft
Related: [playlists.md](./playlists.md), [collaboration.md](./collaboration.md), [notifications.md](./notifications.md), [bookmarks.md](./bookmarks.md)

## Requirements

### Sharing modes

- **SH-1** — A Playlist supports concurrent sharing modes; the Owner controls each independently.
  - **Direct user-to-user share**: Owner adds specific Users by email to a Playlist's recipient list. Only those Users can view.
  - **Public link share**: Owner generates a public URL. Anyone with the URL can listen, no account needed.
  - **Public profile**: shared Playlists may be marked discoverable from the Owner's public profile. _(v2)_
- **SH-2** — Direct user-to-user share recipients are notified via in-app and email (see [notifications.md](./notifications.md)).
- **SH-3** — Public link tokens are unguessable (≥ 128 bits of entropy). Owner can revoke a public link, which invalidates it permanently. Public-link pages are not indexed by search engines.
- **SH-4** — Owner can remove individual direct-share recipients at any time.
- **SH-23** — Only existing accounts can be added directly. The response never reveals whether an email has an account; the UI suggests a public link instead. We don't email people who have no account.
- **SH-24** — A public link page shows the Playlist's name, description and Owner's display name, never their email. It carries a report link (`CMP-15`).

### Access permission

- **SH-5** — Recipients have **read-only** access: they may listen to the Playlist using its current items, Reciter selections, and volume mix. They may NOT edit the Playlist.
- **SH-6** — Recipients and link visitors have their own resume position on the shared Playlist (independent of the Owner's progress).
- **SH-7** — Recipients may leave Comments on the Playlist (see suggestion lifecycle below). _(v2)_
- **SH-8** — Recipients may NOT re-share the Playlist via the platform's share UI.

### Suggestion lifecycle — comment-style (v2)

- **SH-9** — A Recipient with view access may post a Comment on a shared Playlist. Comments are free-form markdown text up to 2 KB. Recipients use comments to request changes (e.g., "please use Reciter Y for Surah 2"). _(v2)_
- **SH-10** — The Owner sees comments in the Playlist editor and is notified per [notifications.md](./notifications.md). _(v2)_
- **SH-11** — The Owner may edit the Playlist freely in response (or ignore the comment). There is no structured "change object" or diff-apply mechanism in v1. _(v2)_
- **SH-12** — The Owner may mark a Comment as **resolved** or **dismissed**. The Comment author is notified of the state change. _(v2)_
- **SH-13** — A Comment author may edit or delete their own Comment until the Owner marks it resolved. After resolved, comments are read-only history. _(v2)_
- **SH-14** — Comments are visible to: the Owner, all current direct-share recipients, and anyone viewing via public link / public profile. The Comment author's username is shown alongside the comment. _(v2)_

### Access requests (out-of-band URL sharing) (v2)

In v1 a non-authorized User opening a Playlist URL sees "You don't have access to this playlist".

- **SH-15** — Personal URL sharing (e.g., Recipient copies the URL and sends it via WhatsApp to a non-recipient) is outside the platform's control. When a non-authorized User opens the URL, they see a **"Request access"** prompt. _(v2)_
- **SH-16** — Submitting an access request notifies the Owner (in-app + email). _(v2)_
- **SH-17** — The Owner can approve (granting direct-share access to that User) or deny the request from the notification or from a dedicated access-requests page. _(v2)_
- **SH-18** — Denial is silent: the requester sees no specific denial notification, only an unchanged "no access" state. _(v2)_
- **SH-19** — Public-link-shared Playlists skip the access-request flow: anyone with the URL has view access directly. _(v2)_

### Public profile (v2)

- **SH-20** — A User may turn on a public profile page (off by default; usernames arrive with this feature) at a stable URL (`/u/<username>`). The page lists Playlists the User has chosen to mark as discoverable. _(v2)_
- **SH-21** — A Playlist is discoverable from the public profile only when the Owner has explicitly enabled it. Discoverability is independent of the public-link toggle (but practically often co-enabled). _(v2)_
- ~~SH-22~~ — deprecated: there are no paid tiers.

## Rules / invariants

- A Playlist's Owner cannot be a recipient (Owner has implicit full access).
- Removing a recipient revokes their resume-position record on that Playlist (or marks it dormant — not deleted in v1, but inaccessible).
- A revoked public link can never be reactivated; the Owner must generate a new link with a new token.
- Bookmarks have no sharing endpoint.
- Direct-share recipient lists have no fixed limit in v1; soft limit may be added later for abuse prevention.

## Acceptance

- `POST /playlists/:id/share/users {emails:["alice@…"]}` adds Alice; Alice's `/me/shared` returns the playlist.
- `POST /playlists/:id/share/link` returns a URL like `/p/<token>` for any verified Owner.
- `GET /p/<valid-token>` returns the Playlist read-only, without signing in, and exposes no email address.
- Adding an email that has no account returns the same response as one that has.
- `GET /playlists/:id` by a non-Owner non-recipient returns 403 with a "no access" error code. In v2 it carries the "Request access" hint.
- v2: `POST /playlists/:id/access-requests` from a non-recipient notifies the Owner.
- v2: Owner approves the access request → requester is now in the direct-share recipient list and can `GET /playlists/:id`.
- v2: A Recipient `POST /playlists/:id/comments {body_md:"..."}` succeeds; Owner is notified.
- v2: Comment author can `PATCH` their own comment until Owner marks `state: resolved`; after that, edit returns 422.
- v2: `GET /u/<username>` returns discoverable Playlists when the profile is on, 404 otherwise.
- Public link `DELETE` invalidates the token immediately; subsequent `GET /p/<old-token>` returns 410 Gone.

## Open questions

- Comment thread replies (nested) — decide with the v2 comment design.
- Per-comment reactions (likes) — defer.
- Block list / mute (Owner blocks a specific User from commenting) — needed before comments ship.
