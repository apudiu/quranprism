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
| S17 | Palettes to choose from | **Decided by the owner (W10): green and gold.** The three palettes shown before are gone | A Mushaf cover the owner sent as the example | done |
| S18 | Size of the text on the listening page | Arabic 28 px on a phone and 34 px on a computer, line height 2.5; translation 18 and 20 px; the listener can enlarge both together up to 200 % | No source gives numbers; with less height a pause mark touches the line above. 200 % is WCAG 1.4.4 | low |
| S19 | The player in Persian | Everything turns to right to left except the play, previous and next buttons | Usual practice for the buttons; the mirrored seek bar is asked for in the acceptance of `localization.md` | low |
| S20 | Showing what is being read | A tint and a speaker sign on the line that is read. No marking word by word | Marking by word is v2 (`content.md`) | middle |
| S21 | Writing Surah names in Latin letters | Without marks: Al-Fatihah | It is what people type when they search | low |
| S22 | Lists of Surahs and Reciters | One list with lines, no pictures of Reciters, no counts of listeners | `listening.md` forbids rankings and popularity | low |
| S23 | Dates and times | 12-hour clock only in English; dates follow the language; the week begins on Sunday | The standards for the languages differ; one simple rule | low |
| S24 | An account whose address is not confirmed | May sign in and listen, but saves nothing | `ACC-2` | low |
| S25 | Lockout | Ten failures in a row lock the address for 15 minutes from the last one. Unknown addresses are treated alike, and a reset by mail ends it | `ACC-9`; nobody learns who has an account | low |
| S26 | A refresh token that was already used | Answered for 30 seconds more, for two tabs and lost answers; later it ends all sessions that came from the same sign-in | Usual practice against stolen tokens | low |
| S27 | Disabling accounts | A permission of its own, `user:disable`. The last administrator cannot be disabled. Only somebody who knows the password is told that the account is disabled | `ACC-7`; otherwise anybody could ask about any address | low |
| S28 | Changing the address | Needs the password and both links within 24 hours; a new password ends a change that is under way | `ACC-10` | low |
| S29 | An address that is taken | Sign-up says so. Reset and sending the link again never do | The form is useless otherwise; the PRD asks for silence only on reset | low |
| S30 | Terms, privacy and age | One box, stored as three consents with the version of the text and the time | `PRV-18`, S13 | low |
| S31 | IP addresses | None in sessions or attempts to sign in | `PRV-16` | low |
| S32 | Which text a recording was read from | Every upload names it and how we know. A publisher's recording without that statement is taken only for Surahs whose words are the same in every version of the text since it was recorded | Otherwise text and voice may differ and nobody would notice (`REC-15`). **It makes the demo smaller: some Surahs of a language may be missing** | middle |
| S33 | Added words that a narrator does not read | Shown, and marked as not read | `TRA-12`, `REC-14` | low |
| S34 | Loudness | Voices are only turned down, to −20 LUFS, never up. On an iPhone nothing is evened out and the volume of a language cannot be set, until the test of OQ-20 | A web page on an iPhone cannot set the volume of a sound (`PB-28`, `PB-17`) | middle |
| S35 | How fast something withdrawn is gone | Within five minutes everywhere, at once in the API | Caches make the service fast on slow connections | low |
| S36 | Blocked countries when the country is unknown | Counts as blocked, for what has a block at all | `SRC-8`: the careful side | low |
| S37 | A text version that changes while somebody listens | The Surah goes on in the version it began with. If its files are gone, that language is left out for the rest of the Surah, with a notice | Never two versions in one Surah (`CMP-3`) | low |
| S38 | Translation text and search engines | Pages for search engines hold the Arabic, names and numbers, no translation text; that comes with the audio | So that no cached page shows a text that is blocked, withdrawn or another version. It costs some visitors from searches | middle |
| S39 | A Source that declines | One command deletes its texts and recordings for good, and leaves a line in the audit log | `SRC-19`, and terms of providers | low |
| S40 | The admin app and the server | Plain files, not rendered on a server | Only staff use it; nothing in it is for search engines | low |
| S41 | Signed in, but no member of staff | A notice, and after 10 seconds on to the web app, with "Stay here" | `ADM-15`; time limits need a way to stay (WCAG 2.2.1) | low |
| S42 | Forgotten password and own account of staff | In the web app | One place for both kinds of people | low |
| S43 | Permissions of a group | Switches that work at once. Removing a member and deleting a group ask first | The usual pattern; both are in the audit log | low |
| S44 | Addresses of admin pages | Hold the filters, but never an email address that was searched for | Addresses end up in histories and logs | low |
| S45 | Two parts of a playlist that meet inside joined Ayahs | Each is extended to the whole passage, so the passage is heard twice, and the player says so | `PB-20`; nothing is cut and nothing left out | low |
| S46 | A recording whose day is unknown | Is not taken over by the import; an admin has to find out which text was read | S32, made stricter: the version in force on that day counts too | middle |
| S47 | An outage at a source of streamed audio | Withdraws nothing until three days in a row without an answer. A changed or deleted file counts at once | Otherwise one bad hour would take the Arabic away | low |
| S48 | Which schools leave out which sajdah | 22:77: Hanafi and Maliki. 38:24: Shafi'i. 53:62, 84:21 and 96:19: Maliki. Said as a fact, with "others may differ", and not confirmed by a scholar yet | From the page cited in the research notes; it says nothing of the Hanbali school. "Obligatory" and "recommended" in Tanzil's file are left out, because that is a ruling (`CMP-12`) | low |
| S49 | Meanings of the Surah names | Drafted in five languages, each marked "not reviewed" | S4; speakers have to look at `surah-names.json` | low |
| S50 | What happens when the Arabic text fails its check | The Quran text is closed with a message; signing in and everything else goes on | A wrong letter is worse than no text (`CON` rules) | low |
| S51 | Changing an address that was never confirmed | Only the new address gets a link | The old one may be mistyped and proves nothing. A confirmed old address still has to agree (`ACC-10`) | low |
| S52 | Surah names for readers of Persian (`LOC-6`) | The Arabic name and the meaning, without the Latin letters, which can still be searched for | They read the Arabic script; Latin letters beside it only disturb | low |
| S53 | Meanings of the Surah names that exist already | Chinese, English and French follow the customary names; Persian and most of Bangla are worded for this product. The file says which | S49 stays: a speaker of each language has to look at them | low |
| S54 | A publisher's MP3 with a cover picture or tags inside | Is taken as it is, with one cover at most; staff see the picture and the tags as a finding before they clear the file. Two pictures or data between the sound are refused | `REC-11`: a file is never changed; refusing would shut out honest files, and a picture nobody looked at would be served by us | low |
| S55 | A damaged MP3 that still plays | Is refused; the publisher's file has to be got again | It gives wrong loudness and may stop before the end of the Ayah | low |
| S56 | Fonts for Chinese readers | The font of the device comes first; ours only fills gaps, at most 300 kB on a page | Phones that read Chinese have the font; 6.5 MB for a list of names is a minute on a slow line | low |
| S57 | What a saved position holds (`PB-11`) | The Reciter too | `PB-12` asks to begin the passage again when the Reciter has changed; without the name nobody can tell | low |
| S58 | Repeating (`PB-8`, `PB-9`, `PB-29`) | After its count, repeat passage or range turns itself off. A range lies inside the Surah that is playing, and leaving it by hand ends it. The Bismillah is read once and not repeated with Ayah 1; repeat all reads it again | `PB-8` speaks of the current passage; `PB-21` ties the Bismillah to the start of the Surah | low |
| S59 | The Bismillah when an item from Ayah 2 is extended to Ayah 1 | Is read | The Surah is then heard from its start (`PB-20`, `PB-21`) | low |
| S60 | "Previous" | Starts the passage again after 3 seconds, before that it goes to the one before | Usual in players | low |
| S61 | Changing languages or a Reciter during a passage | A language switched on comes in its turn, or from the next passage if its turn is over. A new Reciter for what is being read starts that file from its beginning | Nothing is heard twice or left out | low |
| S62 | A Surah for which no chosen language can be played | Playback stops and asks; it does not go on to the next Surah by itself | Nothing is passed over in silence (`PB-31`) | low |
| S63 | No network while listening | The player tries for about five minutes, then waits for the listener | A tunnel or a lift must not end it, and an empty battery is no help | low |
| S64 | Listening before a publisher's recording goes public | A person listens to every Surah before its audio check is cleared, not only for recordings that we commissioned (`SRC-15`) | An MP3 has no checksum over its sound: of 120 files with a few changed bits, programs noticed 14 | middle: it takes staff as long as the recording lasts |
| S65 | A language switched on makes the passage larger while it is read | Playback goes on where it is if the Ayahs before it were heard just now; if not (after a jump), the passage starts anew | `PB-20`: nothing is cut | low |
| S66 | What stays when a Source declines and is purged | Names, one audit row, and the permission records with their letters, all marked withdrawn. Texts and audio go | Proof of what was allowed and until when, if somebody asks later | middle: a lawyer should say how long letters may be kept |
| S67 | First and last day of a permission | Counted in UTC, and the last day counts as a whole | One answer for every server and listener | low |
| S68 | A permission that replaces an earlier one | Ends the earlier one on its first day, for good. Withdrawing the newer one does not bring the old one back | Else a withdrawal would quietly give rights back | low |
| S69 | A listener whose country is unknown | Gets only what is allowed worldwide and blocked nowhere | The careful side (`SRC-8`) | low |
| S70 | Going on where somebody stopped, when joined Ayahs changed since | The passage starts again from its first Ayah. An Ayah nobody has heard is never left out; hearing something twice is the lesser harm | The position remembers its passage, so this happens only when the passage really changed | low |
| S71 | The same person does something several times (`NOT-4`) | They move to the front and count once while they are among the five that are kept; the notification is unread again | Only five people are stored for each | low |
| S72 | How long notifications are kept | 90 days once read, a year unread. The link that stops an email works for 400 days | The PRD names no time; people open old mails | low |
| S73 | A server that dies while it sends an email | The email counts as sent | Rather one mail too few than two; the inbox has it | low |
| S74 | Limits of bookmarks | 10,000 for a person, 200 categories, 50 categories on one bookmark. The Ayah of a bookmark cannot be changed, a category can be renamed | Nobody honest reaches them | low |
| S75 | Why a public link was disabled | Stands on the page, not in the email | Words of staff do not belong in a mailbox | low |
| S76 | What stays of an erased account | Nothing in `users`; the audit log keeps its entries without the person, whether they acted or were acted on, and is not part of the export | `PRV-5` allows it, and an empty row helps nobody | middle: a lawyer should look at the audit log and the export |
| S77 | Which text of an Edition is the newest | The one the publisher released last, not the one we imported last | Fetching an old file later must not end a permission that holds only for the newest text (S15) | low |
| S78 | Round brackets in a translation: words of the translator or an aside? | A person answers it once for each file, nothing is assumed | Publishers use them differently | low |
| S79 | The same words in another kind of file | Refused with a sentence, no new version | Nothing changed for a listener | low |
| S80 | Many findings that are alike | One answer may cover all of them, only for reading, markup and odd characters, and only by somebody who states how many there are | Answering 4,000 times the same makes people stop reading | low |
| S81 | Who sees that a translation's file is really right | Before a text goes public, a person compares it with the publisher's own page or book, Surah by Surah: the first Ayah, the last, and one or more drawn by chance. For a newer version only the Surahs whose words changed | A program cannot see everything: a lost line whose followers moved up was missed in up to half of the trials, exchanged neighbours nearly always. **It costs staff a few hours for each translation** | middle |
| S82 | After a phone call or another app took the sound | Playback waits for the listener and does not go on by itself | Nobody should be surprised by a voice | low |
| S83 | Previous, next and the place on the lock screen | The place is that of the file being heard, and jumping there stays inside it | Title and voice on the lock screen belong to that file | low |
| S84 | A link from a mail that is used, too old or unknown | One sentence for all three, with a way to get a new one | The API answers alike for all three, and the reader does the same in each case | low |
| S85 | Long recordings | A file above 1 MB (about a minute) is played from its address and not from memory, in every browser | WebKit began long files from memory at a wrong place. A wrong beginning is worse than a short gap | low |
| S86 | The site is open in two tabs | The tab that starts to play goes on, the others pause and wait for the listener | Two voices over each other help nobody; the PRD says nothing about it | low |
| S87 | A Reciter who also reads the footnotes, and a note changes in a newer text | The notes belong to the fingerprint of what they read, so the recording does not move to the new text by itself | Otherwise listeners would hear a note that the translator has changed (`CMP-3`) | low |
| S88 | A verse that holds only words added by the translator, for a Reciter who leaves those out | That Surah is not published for this Reciter, and staff are told which verse it is | Every verse is covered or the Surah is not published (`CMP-4`); hardly ever happens | low |
| S89 | Deleting an account | Asks for the password, ends all sessions at once, and a mail names the day. For the 30 days the account is there for nobody else. The last administrator cannot leave | Nobody deletes the account of somebody who left a computer open; whoever leaves is not shown to others meanwhile | low |
| S90 | The copy of one's own data | One in 24 hours. The mail holds no link to the file; it is fetched in the settings by whoever is signed in, for seven days | The file holds everything about a person, and mails are read by others | low |
| S91 | Somebody who cannot sign in asks for their data or for deletion | Staff do it with a command, with a reason in the audit log | The right does not depend on the password (`PRV-1`, `PRV-4`). How staff make sure who is asking: a lawyer should look at it | middle |
| S92 | Staff who confirmed a voice or listened to a recording, and whose account is erased | Their name goes; that a member of staff did it, when and what, stays, and the confirmation still counts | The proof needs that somebody did it, not who (`PRV-5`, `PRV-8`). Names in the letters of publishers stay with the letters (S66) | middle: a lawyer should look at it |
| S93 | The copy of one's own data needs no password | Being signed in is enough, and a mail goes out each time | As S90; whoever sits at an open computer sees most of it anyway | low |
| S94 | An account that is disabled by staff while its owner is leaving | Is erased after the 30 days all the same | The owner asked for it, and nobody else may take that away (`PRV-4`). Whoever is disabled cannot sign in, so they cannot change their mind by that; staff can still help them | low |
| S95 | What a demo may show before the permission is there (`SRC-16`) | Only the permissions and the confirmation of the voice are not asked for yet. The Source is approved as a recognised publisher, a recording made for us has its permission, and somebody has listened to it | The demo is shown to the owners of the rights: it has to be as careful as the public site in everything but their answer | low |
| S96 | A Reciter that staff withdraw | Goes back to draft with the reason in the log, and comes back only through the same checks | One way to the listeners, not two | low |
| S97 | A country in which only the newest text is allowed, and a Reciter who still reads an older one in some Surah | The whole Reciter is blocked there until all of their Surahs are on the newest text | A block is said for a Reciter; the careful side, since the other one would show a text that nobody allowed. The page for staff names the reason | middle: it takes a voice away for a time in such a country |
| S98 | Only the newest text is allowed, and the newest differs in a footnote alone | The older one no longer counts as the newest in that Surah: words and notes have to be the same | The page shows the notes as well, and a publisher may correct one for a good reason. It costs little: the recording still fits, so staff can move the Surah to the newest text at once | low |
