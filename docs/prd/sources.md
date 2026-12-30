# PRD · Sources

Who we accept translations and recordings from, what permission we need, and how mistakes get fixed. This is what keeps the catalog pure.

Status: draft
Related: [translation.md](./translation.md), [recitation.md](./recitation.md), [compliance.md](./compliance.md), [admin.md](./admin.md), `docs/decisions/0002-translation-integrity.md`, `docs/research/translation-sources.md`

## Requirements

### Known sources

- **SRC-1** — Every Edition and every Reciter belongs to one approved Source (the publisher or rights holder). No approved Source, no publishing.
- **SRC-2** — A Source is approved only if it is a recognised publisher: an Islamic institution or ministry, an established publisher that has issued the work, or a university press. The work must also have a named translator or named team, an identifiable edition, and a traceable origin.
- **SRC-3** — Not accepted, even if the text looks right: anonymous uploads, scraped copies, community datasets without source records, and mirrors of another publisher's text.
- **SRC-4** — Each Source has a written permission record: what it covers (text display, recording narration, audio hosting, storage), countries, dates, required credit wording, update duties, and the document itself. Being publicly downloadable is not permission.
- **SRC-5** — Works from any recognised publisher are accepted, across Muslim traditions and academia. The publisher and its own description of its approach are shown. We never rank them and never show a "verified" or "approved" badge, because no body approves translations worldwide.

### Human voice

- **SRC-6** — Before a recording is published, its publisher confirms in writing that a human read it. Recordings we commission need a named narrator, a signed statement and sample raw takes.
- **SRC-7** — The narrator's name is shown when known. Otherwise the UI says "Narrator not named by publisher".

### Availability

- **SRC-8** — An Edition or Reciter can be blocked per country when law or a licence requires it. The default is available everywhere. A blocked item is shown as unavailable; it is never silently replaced by another translator. The listener's country is worked out per request and not stored.
- **SRC-9** — A public Sources page lists every published Edition and Reciter with publisher, translator, narrator, version, fingerprint (checksum), licence and date added.
- **SRC-10** — When permission expires or is withdrawn, the content is unpublished by the date the permission requires.

### Errors

- **SRC-11** — Anyone, guests included, can report a problem with an Ayah: wrong text, wrong audio, audio quality, or other, with an optional note of up to 500 characters. No contact details are collected.
- **SRC-12** — We never correct a translator's text ourselves. Confirmed errors go to the publisher, and we take their corrected version (`TRA-14`). Our own mistakes, such as audio on the wrong Ayah, are fixed directly.
- **SRC-13** — Confirmed corrections appear in a public change log on the Sources page.

### Filling language gaps

- **SRC-14** — Order for a language without usable audio: ask the owners of an existing recording, then commission a human narrator.
- **SRC-15** — Commissioning requires written permission to record that text. The narrator reads one frozen text version. Someone other than the narrator listens to the whole recording against the text before publishing.

### Demo before permission

- **SRC-16** — v1 is built and finished first, then shown to rights holders as a working private demo so they can review it and decide. Content awaiting permission is marked `demo`: it works in the demo and can never appear on the public site.
- **SRC-17** — The demo opens only with an access link we hand out. It is not indexed by search engines, says "Demo, permission pending" on every page, credits every source, and takes no donations.
- **SRC-18** — The demo uses only content whose published terms already allow this use: Tanzil text, QuranEnc text and audio, and Quran Foundation streams. Recordings with no published terms (Greentech, IslamInSpanish) are not copied into it; their owners see the demo in other languages.
- **SRC-19** — If a rights holder declines, their content is removed from the demo and our storage promptly. Content moves from `demo` to `published` only when SRC-4 and SRC-6 are met.

## Launch catalog

Nothing here is cleared yet. "Candidate" means a full verse-by-verse recording was found from a publisher with republishing terms.

| Language | Text / voice | Source | State | Next step |
|---|---|---|---|---|
| Arabic (text) | Uthmani, Hafs | Tanzil v1.1 | Licence allows use | Credit and link |
| Arabic (audio) | 12 recitations | Quran Foundation | Streaming allowed, no copies | Register as developer |
| Arabic (audio, fallback) | Huthify, Muaiqly, Ayyoub, Muhanna, Akhdhar | King Fahd Complex | Permission page is gone from new site | Written confirmation, then split by Ayah |
| English | Rowwad Translation Center | QuranEnc | Candidate | Use in demo, then letter |
| French | Rachid Maach | QuranEnc | Candidate | Use in demo, then letter |
| Chinese | Ma Jian, revised by M. Sulaiman | QuranEnc | Candidate | Use in demo, then letter |
| Persian | Persian edition (`persian_ih`) | QuranEnc | Candidate | Use in demo, then letter |
| Bangla | Muhiuddin Khan / Sharif Bayzid | Greentech Apps Foundation | Recording exists, terms unknown | Ask owner; else commission |
| Spanish | Abu Mujahid Fletcher | IslamInSpanish | By Surah only, translator not stated | Ask owner; else commission |
| German | none usable | — | Gap | Commission |

**QuranEnc letter must ask**: are all narrators human, and who are they; do the republishing terms cover audio; may we keep the text version that was read instead of the latest; is a donation-funded service acceptable; may we record their texts in other languages.

## Rules / invariants

- Demo use is not permission. No publish without: approved Source, permission covering every use we make, human-voice confirmation, and a passed import check (`ADM-17`).
- Donors and sponsors have no say over the catalog (`FUN-4`).
- Content fetched from Quran Foundation is streamed from its servers and never rehosted.

## Acceptance

- Publishing an Edition or Reciter without a permission record returns 422 and names what is missing.
- Publishing a Reciter without human-voice confirmation returns 422.
- Content marked `demo` is absent from every public page and API response; opening the demo without an access link is refused.
- Blocking an Edition in one country hides it there only; a playlist using it says so and does not switch translators.
- The Sources page shows the same version and checksum as the live catalog.
- A guest can submit an Ayah report without an account; it appears in the admin queue.

## Open questions

- **OQ-19** If QuranEnc does not allow keeping the version that was read: use its audio only where the latest text still matches what is spoken, and commission the rest?
- **OQ-6** Who does the listening check for each commissioned language?
- **OQ-7** Written criteria for "established publisher" (years active, print edition, ISBN) — tighten after the first ten decisions.
