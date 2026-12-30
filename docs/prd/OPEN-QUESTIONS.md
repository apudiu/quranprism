# Open questions

Everything that is not decided and that somebody has to decide, from all PRDs, in one list. Once answered, the answer goes to [DECISIONS.md](./DECISIONS.md), and the question is removed here and from its PRD.

- The numbers are stable. A gap is a question that was answered.
- "Blocks" says what cannot be finished without the answer.
- Each has a recommended answer. It is only a proposal: **nobody builds on it before it was confirmed.**
- What a PRD defers to v2, or calls out of scope, is decided and does not stand here.

## Product owner

| # | Question | Blocks | Recommended | PRD |
|---|---|---|---|---|
| OQ-1 | What is the longest password we accept? bcrypt reads only the first 72 bytes, so "no maximum" (`ACC-4`) cannot be kept | sign-up and password change are built | 72 bytes, with a clear message: long enough for any passphrase, and nothing is cut off silently | [accounts](./accounts.md) |
| OQ-2 | May speech-to-text be used inside the admin app to find audio on the wrong Ayah? It would only raise a flag | the audio checks (`ADM-*`) | Yes: it never creates or changes audio, so `CMP-2` allows it, and a wrong Ayah is hard to notice by ear | [admin](./admin.md) |
| OQ-3 | May visitors register interest in a language that has no audio yet? | the language list | Not in v1: it collects contact data for little use. The report link takes requests | [listening](./listening.md) |
| OQ-4 | Who translates and reviews the interface in each language? | the launch languages (`LOC-*`) | A named volunteer for each language, reviewed by a second speaker; a language without both waits | [localization](./localization.md) |
| OQ-5 | Which Arabic recitations are offered at the launch, and which one is chosen at first? | quick listen | Few, all murattal and Hafs, with Mahmoud Khalil al-Husary at first: slow and clear | [recitation](./recitation.md) |
| OQ-6 | Who does the listening check for each language that we have recorded? | publishing a commissioned recording | A native speaker who is not the narrator, named in the record | [sources](./sources.md) |
| OQ-7 | What makes a publisher "established" (years, print edition, ISBN)? | the allowlist | Write it down after the first ten decisions, from what was accepted and refused | [sources](./sources.md) |
| OQ-8 | Does the long seek move through the whole playlist or through the current Surah? | the player | The current Surah, with the list for longer jumps: a whole playlist is too long for one bar | [playback](./playback.md) |
| OQ-9 | Is a yearly summary of income and costs published? | the Donate page | Yes: people who give want to see where it goes | [funding](./funding.md) |

## A scholar

| # | Question | Blocks | Recommended | PRD |
|---|---|---|---|---|
| OQ-10 | May donations be called sadaqah or waqf? | the text of the Donate page | Say "donation" until a scholar has answered. Never zakat | [funding](./funding.md) |
| OQ-11 | Is the wording of the sajdah note right, and does each school name 38:24 or 38:25? | `CON-*` | Ask before the text is shown to anybody outside | [content](./content.md) |
| OQ-12 | Pausing the recitation for a translation, different reciters in one session, listening while asleep: is there anything against them? And whom do we ask? | the player, the sleep timer | Ask one scholar about all three at once, before the private demo | [compliance](./compliance.md) |
| OQ-13 | Is ta'awwudh suggested before playback? | quick listen | Ask together with the question above | [listening](./listening.md) |

## A lawyer

| # | Question | Blocks | Recommended | PRD |
|---|---|---|---|---|
| OQ-14 | How old must somebody be to open an account? EU countries say 13 to 16 | sign-up, terms | 16 everywhere until a lawyer has answered: listening needs no account | [accounts](./accounts.md) |
| OQ-15 | Is holding an account, bookmarks or notes here already sensitive data under EU law, so that sign-up needs explicit consent? | sign-up, `PRV-*` | Ask before the public launch | [privacy](./privacy.md) |
| OQ-16 | In which countries must the service, or a translation, be closed or changed? | `SRC-8` | Ask before promoting the service in one of them | [compliance](./compliance.md) |
| OQ-17 | Which EU rules on user content apply to public links of a small service? | sharing | Ask before public links are open | [compliance](./compliance.md) |
| OQ-18 | In which legal form are donations received, and how are they taxed? | the Donate page going live | Ask first: the page cannot open without it | [funding](./funding.md) |

## A rights holder

| # | Question | Blocks | Recommended | PRD |
|---|---|---|---|---|
| OQ-19 | If QuranEnc does not let us keep the version that was read, do we use its audio only where the latest text still matches? | ADR 0002 | Yes, and record the rest ourselves: purity comes before coverage | [sources](./sources.md) |

## A test

| # | Question | Blocks | Recommended | PRD |
|---|---|---|---|---|
| OQ-20 | Does the next track start in the background on an iPhone, in the installed web app (WebKit 261858)? | public launch, `PB-27` | Test when an iPhone can be borrowed (D18). Until then the playback method stays swappable | [playback](./playback.md) |

## The look

How the apps look is settled topic by topic with the product owner, in [DESIGN.md](../DESIGN.md). Every topic there is open.
