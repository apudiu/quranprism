# Product Requirements

What quranprism must do and **why** — the product/business source of truth.

- **What was decided** → [DECISIONS.md](./DECISIONS.md). It is binding, and no PRD may contradict it.
- **What is still open** → [OPEN-QUESTIONS.md](./OPEN-QUESTIONS.md). **What was settled for the owner while v1 was built** → [SETTLED.md](./SETTLED.md).
- **HOW** we build it → `docs/decisions/` (engineering ADRs).
- **What's being worked on now** → `tasks/`.

## Vision

Anyone, anywhere, can listen to the Quran and understand it in their own language. quranprism plays the Arabic recitation verse by verse, followed by human-read translations in the languages and voices the listener chooses.

**Primary listener**: Muslims who don't know Arabic. The product stays open and usable for everyone else.

**Core**: listening. Everything else (playlists, bookmarks, sharing) is an add-on and never gets in its way.

**Purity**: every translation is heard exactly as its translator published it. One translator's words are never mixed with another's inside a Surah, never edited, and always labelled. See [translation.md](./translation.md) and [sources.md](./sources.md).

## Access (canonical)

Everything is free for everyone. There is no paid tier. An account is only needed to keep things.

| Capability | Guest | Account | Release |
|---|---|---|---|
| Listen: any language, reciter, Surah, range or Juz | ✓ | ✓ | v1 |
| Setup and resume point remembered on the device | ✓ | ✓ | v1 |
| Open a playlist from a public link | ✓ | ✓ | v1 |
| Report a problem with an Ayah | ✓ | ✓ | v1 |
| Playlists, bookmarks, categories, notes (unlimited) | — | ✓ | v1 |
| Share a playlist with a person or by public link | — | ✓ | v1 |
| Optional sync of resume point, optional history | — | ✓ | v1 |
| Comments and access requests | — | ✓ | v2 |
| Public profile | — | ✓ | v2 |
| Collaborative playlists and sync listening | — | ✓ | v2 |
| Offline downloads | tbd | tbd | v2 |
| Native apps | tbd | tbd | v2 |

**No ads, ever.** Funding is donations only: [funding.md](./funding.md).

## v1 launch gate

Order: finish v1, show it to rights holders as a private demo (`SRC-16`), receive permissions, then open to the public.

The public launch happens when the v1 scope is complete **and** all of these hold:

1. Arabic plus at least two translation languages are live, each with written permission and human-voice confirmation (`SRC-4`, `SRC-6`).
2. Locked-screen playback passes on a real iPhone and a real Android phone (`PB-27`).
3. Privacy policy, terms and the data protection assessment are done (`PRV-17`, `PRV-23`).
4. The public Sources page is live (`SRC-9`).

## Domains

| Domain | File | IDs | Scope |
|---|---|---|---|
| Listening | [listening.md](./listening.md) | `LSN-*` | Quick listen, first visit, choosing languages and reciters, browsing |
| Playback | [playback.md](./playback.md) | `PB-*` | Player view, sequence, seek, repeat, timer, background play, resume |
| Content (Surah, Ayah) | [content.md](./content.md) | `CON-*` | Canonical Arabic text and structure |
| Translation | [translation.md](./translation.md) | `TRA-*` | Languages, translators, editions, text versions |
| Recitation | [recitation.md](./recitation.md) | `REC-*` | Reciters and narrators, audio, coverage rules |
| Sources | [sources.md](./sources.md) | `SRC-*` | Who we accept content from, permissions, errata, launch catalog |
| Playlists | [playlists.md](./playlists.md) | `PL-*` | Composition, language stack, per-Surah reciter selection, volume mix |
| Bookmarks | [bookmarks.md](./bookmarks.md) | `BM-*` | Ayah bookmarks, categories, notes, personal-only |
| Sharing | [sharing.md](./sharing.md) | `SH-*` | Direct share and public links (v1); comments, requests, profiles (v2) |
| Collaboration | [collaboration.md](./collaboration.md) | `COL-*` | v2: multi-editor playlists and sync listening |
| Accounts | [accounts.md](./accounts.md) | `ACC-*` | Guests, sign-up, profile, sessions |
| ACL | [acl.md](./acl.md) | `ACL-*` | Permission-Group-User authorization model |
| Notifications | [notifications.md](./notifications.md) | `NOT-*` | In-app + email, coalesced events |
| Admin | [admin.md](./admin.md) | `ADM-*` | Catalog ops, import checks, audio pipeline, reports, audit log |
| Localization | [localization.md](./localization.md) | `LOC-*` | UI languages, right-to-left, translated pages |
| Funding | [funding.md](./funding.md) | `FUN-*` | Donations and sponsors page |
| Compliance | [compliance.md](./compliance.md) | `CMP-*` | Inviolable rules, labelling, country rules |
| Privacy | [privacy.md](./privacy.md) | `PRV-*` | Listening data, export/delete, data handling |

## Words we use

- **Reciter**: a voice reading Arabic. **Narrator**: a voice reading a translation. Both are one `Reciter` record in the catalog; the UI uses the right word.
- **Edition**: one published form of a translator's work. **Text version**: an exact, frozen snapshot of an edition.
- **Segment**: a piece of translation covering one Ayah, or several the translator joined.
- **Layer**: one language plus its chosen reciter in a listening setup.
- **Passage**: the smallest run of Ayahs that no layer's segment crosses. Usually one Ayah.

## Conventions

- Requirement IDs are **stable** — never renumber. Cite from code comments, task files, and ADRs (e.g. "implements `PL-3`").
- No tag means v1. `_(v2)_` means deferred: don't build it, don't design it out.
- To retire a requirement: strike it (`~~PL-9~~ deprecated`) briefly, then delete.
- Keep each file **minimal** — requirements, not prose. Prune the obsolete.
- Product/business rules live here, not in code or `CLAUDE.md`. Engineering choices go to `docs/decisions/`.
- A question that comes up goes under "Open questions" of its PRD and into OPEN-QUESTIONS.md with the next free number. Nobody guesses the answer.
- Add a domain by copying [`_TEMPLATE.md`](./_TEMPLATE.md).
