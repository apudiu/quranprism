# Settled for the product owner, to be reviewed

While v1 was built the product owner was not asked (W8). What the PRD left open was settled from the PRD, then from the
research, then from what is usual in the industry. **Everything here waits for a look.** What is confirmed moves to
[DECISIONS.md](./DECISIONS.md); what is not is changed.

"Cost to change" says how much work it is to decide otherwise later: low (a text or a setting), middle (a screen or a
rule), high (data or addresses).

| # | About | Settled | Why | Cost to change |
|---|---|---|---|---|
| S1 | OQ-1, longest password | 72 bytes, refused with a clear message above that | bcrypt reads no more; as recommended | low |
| S2 | OQ-2, speech-to-text as a check | Allowed by the rules, but not part of v1. The audio check has the length, silence and duplicate rules of `ADM-20` | It would add a critical outside dependency, and nothing in v1 needs it | low |
| S3 | OQ-3, interest in a language without audio | Not in v1 | As recommended: it collects contact data for little use | low |
| S4 | OQ-4, who translates the interface | The texts are drafted in all five languages (`LOC-8` allows that), and each is marked "not reviewed" until a named native speaker has read it. The launch list asks for that review | Building can go on, and nothing unreviewed is taken for reviewed | low |
| S5 | OQ-5, Arabic recitations at the launch | Al-Husary (murattal, Hafs) at first. Others are added in the admin app | As recommended: slow and clear | low |
| S6 | OQ-6, listening check | The record names the checker, and the narrator cannot be the checker. Who it is, is entered by an admin | `SRC-15` | low |
| S7 | OQ-7, what makes a publisher established | No fixed rule in the software: the admin writes the reason for the approval, and it is kept | The rule is to be written after ten decisions | low |
| S8 | OQ-8, the long seek | It moves through the current Surah. The list of items is for longer jumps | As recommended: a whole playlist is too long for one bar | middle |
| S9 | OQ-9, yearly summary | A place for it on the Donate page, shown once there is one | As recommended | low |
| S10 | OQ-10, wording of donations | "Donation" everywhere. Not sadaqah, waqf or zakat | Waits for a scholar | low |
| S11 | OQ-11, sajdah note | A neutral text, marked as not reviewed by a scholar until somebody has confirmed it | Waits for a scholar; the launch list has it | low |
| S12 | OQ-12 and OQ-13, religious questions on the player | Built as the PRD says. Ta'awwudh is not suggested | No ruling is given by the app. Both are on the launch list for a scholar | low |
| S13 | OQ-14, age for an account | 16, confirmed with the same box as the terms. No date of birth is asked for | As recommended, and it collects nothing | low |
| S14 | OQ-15 to OQ-18, legal questions | Built so that each can be switched: donations stay closed until an address of a payment provider is set, public links can be turned off as a whole, and countries can be blocked | The answers need a lawyer | low |
| S15 | OQ-19, keeping the text that was read | As ADR 0002: the read text is kept. Where a publisher forbids that, its audio is only offered while the texts match | Purity comes before coverage | low |
| S16 | OQ-20, the next track in the background on an iPhone | The player reaches its sound through one small interface, so that the way it plays can be replaced | D18: the test waits for an iPhone | middle |
| S17 | Palettes to choose from | Three on `/design`: green (as now), indigo, plum, each light and dark | Calm, and not the usual gold and green. The owner picks one, the others go | low |
| S18 | Size of the text on the listening page | Arabic 28 px on a phone and 34 px on a computer, line height 2.5; translation 18 and 20 px; the listener can enlarge both together up to 200 % | No source gives numbers; with less height a pause mark touches the line above. 200 % is WCAG 1.4.4 | low |
| S19 | The player in Persian | Everything turns to right to left except the play, previous and next buttons | Usual practice for the buttons; the mirrored seek bar is asked for in the acceptance of `localization.md` | low |
| S20 | Showing what is being read | A tint and a speaker sign on the line that is read. No marking word by word | Marking by word is v2 (`content.md`) | middle |
| S21 | Writing Surah names in Latin letters | Without marks: Al-Fatihah | It is what people type when they search | low |
| S22 | Lists of Surahs and Reciters | One list with lines, no pictures of Reciters, no counts of listeners | `listening.md` forbids rankings and popularity | low |
| S23 | Dates and times | 12-hour clock only in English; dates follow the language; the week begins on Sunday | The standards for the languages differ; one simple rule | low |
