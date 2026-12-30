# Preserving the purity and integrity of Quran translations (text and audio)

Method note. Items marked **[measured]** are this researcher's own analysis on 31 Dec 2026 of files downloaded from the public endpoints linked next to them: 79 QuranEnc CSVs (every translation in its API list), 126 Quran.com API v4 translation resources, 113 Tanzil translation files, the Tanzil and Quran.com Arabic text, and roughly 780 QuranEnc audio files. They are reproducible but not published by a third party. "Word-level" means compared after removing footnote markers, verse-number prefixes, punctuation, case and diacritics. "Adjacent duplicate" means two consecutive verses with identical translation text over 40 characters, excluding verses whose Arabic is itself repeated; it catches merged passages but also some copy errors. Word-level differences include added or removed bracketed words and changed cross-references, not only changed renderings.

## 1. Verse numbering and alignment: what does not map 1:1 to 6,236 verses?

### Takeaway
Two separate problems exist: different numbering schemes (Flügel, Indo-Pak, Ahmadiyya, non-Kufan schools), and translators who render several verses as one passage. The big platforms hide the second problem by copying the whole passage under every verse, with no flag. A per-verse player would then read the same passage aloud up to 12 times.

### Cited Findings
**Numbering schemes**
- Classical sources record seven counting systems: Medina I, Medina II, Mecca, Damascus, Hims, Basra, Kufa — [AUK repository, Farrin](https://dspace.auk.edu.kw/items/c5eff105-85df-4be3-8fc9-952acd91fc63). Kufa is highest at 6,236 and Basra lowest at 6,204 per the search extract of [Farrin's paper](https://www.academia.edu/43510521/THE_VERSE_NUMBERING_SYSTEMS_OF_THE_QUR%CA%BE%C4%80N_A_STATISTICAL_AND_LITERARY_COMPARISON) (full text returned 403).
- The counting differences concern where verses end; they neither add to nor remove from the Quran — [SeekersGuidance](https://seekersguidance.org/answers/general-answers-feeds/why-are-there-differences-in-the-number-of-verses-among-quranic-chapters/).
- In the Warsh reading the Basmala is not counted as a verse of al-Fatiha, and many other verse numbers differ from Hafs — [Answering Islam, citing Encyclopaedia of Islam V:411](https://answering-islam.org/Quran/Text/numbers.html) (a polemical Christian site; used only for the numbering facts).
- **Ahmadiyya editions** count Bismillah as verse 1, so their numbering is "always one verse ahead"; the community's site gives 2:2 where other editions have 2:1 — [alislam.org](https://www.alislam.org/articles/why-is-bismillahir-rahmanir-raheem-counted-as-first-verse/).
- **Flügel (1834)** numbering was adopted by many Western translators, including Arberry; offsets are usually one or two verses, sometimes up to five — [Answering Islam](https://answering-islam.org/Quran/Text/numbers.html). It matched no canonical Muslim system — [GloQur](https://gloqur.de/quran-translation-of-the-week-36-the-impact-of-standardization-max-hennings-1901-quran-translation-and-its-editors/).
- **German, Max Henning (1901)** used Flügel. Schimmel (1960) printed both systems, later Rudolph editions dropped Flügel, and Hofmann (1998) renumbered and also changed readings without saying so in his foreword (e.g. Q 43:24) — [GloQur](https://gloqur.de/quran-translation-of-the-week-36-the-impact-of-standardization-max-hennings-1901-quran-translation-and-its-editors/).
- **Pickthall** followed an Indian text tradition: 6:73 is split in two, 36:34-35 are combined, and the opening letters count as separate verses in suras 10 and 38. Yusuf Ali follows the Egyptian system "most of the time but not always". Some Indo-Pakistani Arabic texts always count the Basmala as verse 1 — [Answering Islam, citing EI](https://answering-islam.org/Quran/Text/numbers.html).

**Merged passages in live digital sources [measured]**

| Text | Merged groups | Verses affected | Longest run |
|---|---|---|---|
| Diyanet İşleri, Turkish — [Tanzil](https://tanzil.net/trans/tr.diyanet) (841 duplicates also on [Quran.com id 77](https://api.quran.com/api/v4/quran/translations/77)) | 568 | 1,409 (22.6%) | 26:124-135 (12 verses) |
| Suat Yıldırım, Turkish — [Tanzil](https://tanzil.net/trans/tr.yildirim) | 440 | 1,043 (16.7%) | 53:45-54 (10) |
| Quraish Shihab/Muntakhab, Indonesian — [Tanzil](https://tanzil.net/trans/id.muntakhab) | 293 | 712 (11.4%) | 56:28-34 (7) |
| Muhammad Saleh, Uyghur — [QuranEnc](https://quranenc.com/en/browse/uyghur_saleh) | 186 | 430 (6.9%) | 56:28-34 (7) |
| Elmalılı Yazır, Turkish — [Tanzil](https://tanzil.net/trans/tr.yazir) | 49 | 105 (1.7%) | 3 |
| Abdulhamid Baqavi, Tamil — [QuranEnc](https://quranenc.com/en/browse/tamil_baqavi) | 31 | 64 (1.0%) | 74:40-42 (3) |

- Example: Diyanet 2:26 and 2:27 carry the same full two-verse text — [Tanzil tr.diyanet](https://tanzil.net/trans/tr.diyanet).
- All 79 QuranEnc files had exactly 6,236 rows with correct keys and no blank verses; 10 of 79 had at least one adjacent duplicate **[measured]** — [QuranEnc list](https://quranenc.com/api/v1/translations/list/).
- QuranEnc sometimes leaves the printed range in the text ("218-219 …" in Turkish Shaban; "40-42." in Tamil Baqavi). In the Quran.com copies of the same two translations that prefix is gone, so the only clue is lost **[measured]** — [QuranEnc turkish_shaban](https://quranenc.com/en/browse/turkish_shaban), [Quran.com id 112](https://api.quran.com/api/v4/quran/translations/112).
- Quran Academy's data standard does mark merges: the text goes on the first verse only and following verses carry the symbol `*` — [Quran Academy](https://quranacademy.gitbook.io/digital-quran/standards-and-conventions/translation-texts).
- Quran Foundation's sync docs say a tafsir row "can cover one verse or a range of verses", so range rows are an accepted model there for tafsir — [Quran Foundation docs](https://api-docs.quran.foundation/docs/tutorials/content-sync/full-copies-and-recovery/).

**Missing rows and shifts in live sources [measured]**
- Quran.com's Chechen resource returned 6,030 rows: all 206 verses of Surah 7 are missing. Kurdish (id 81) returned 6,235: 108:3 is missing. By default the endpoint returns rows with no verse key; adding `fields=verse_key` fixes that — [id 106](https://api.quran.com/api/v4/quran/translations/106?fields=verse_key), [id 81](https://api.quran.com/api/v4/quran/translations/81?fields=verse_key).
- Quran.com's Kannada resource (id 771) has 66 blank verses — [id 771](https://api.quran.com/api/v4/quran/translations/771).
- A user reported in August 2025 that Quran.com's Albanian translation was off by one from 17:47 to 17:74; Quran.com's team confirmed that verse 75's text appeared twice — [Quran.com feedback](https://feedback.quran.com/translation-and-tafsir-errors/p/in-the-albanian-sq-shqip-translation-of-sura-isra-verses-41-74-are-off-by-one).
- Tanzil's own log shows a 2010 fix titled "Duplicate lines removed": 7:151 in Hilali-Khan had been showing the text of 7:152 — [Tanzil change log](https://tanzil.net/trans/log/en.hilali).

### Inferences
- Importing by row position is unsafe. One missing row shifts every later verse with no error raised.
- Store translation text as segments with a start and end verse, not one row per verse. For a merged segment the player should play the Arabic for the whole range, then the translation once.
- A "whole surah covered" rule should mean every verse is covered by exactly one segment, not that there is one audio file per verse.
- Never split a translator's merged passage to force alignment: that creates wording the translator did not publish.
- Numbering scheme should be a field on the edition, with an explicit mapping table to Kufan numbers. The Arabic reciter needs the same field: a Warsh recitation will not align with Hafs-numbered segments.

### Gaps
- Totals for Mecca, Damascus, Hims and the two Medinan counts vary between secondary sources; no accessible primary table found.
- Rodwell's and Palmer's numbering: not confirmed.
- Whether each short duplicate is a deliberate merge or a copy error was not checked against print.

## 2. Do editions differ under the same translator's name, and how are they versioned?

### Takeaway
Yes, heavily. "Translator" is not a sufficient identity; the edition and version are. QuranEnc has version numbers and dates but no public changelog was found, and its text changes often enough that recorded narration goes out of date.

### Cited Findings
**Print history**
- **Yusuf Ali**: the King Fahd Complex 1985 edition removed his introduction and poetry, put Arabic terms back in (zakāt, ṣalāt), and modernised the language; the preface names no revisers — [Yakubovych 2024, ch. 4](https://books.openbookpublishers.com/10.11647/obp.0381.04.pdf). That edition did not credit him on the title page, and Amana's 1989 edition was revised with IIIT — [Wikipedia](https://en.wikipedia.org/wiki/The_Holy_Qur%27an:_Text,_Translation_and_Commentary).
- Sources disagree on how far revisions went: Yakubovych says none of the later Amana/IIIT or Diyanet printings changed the language extensively ([ch. 4](https://books.openbookpublishers.com/10.11647/obp.0381.04.pdf)); Khaleel Mohammed says the 1989 revision was financed to fit Saudi-aligned thought ([MEQ](https://www.meforum.org/middle-east-quarterly/assessing-english-translations-of-the-quran)).
- **Hilali-Khan**: "three extensive revisions in Saudi hands"; 17 editions in WorldCat as of 2023. The 1977 text had almost no Arabic glosses. Q 1:7 named Jews and Christians in 1977/78, dropped them in 1994/96, restored them in 1997, and dropped them again from 2013 — [Yakubovych, ch. 3](https://books.openbookpublishers.com/10.11647/obp.0381.03.pdf).
- **Saheeh International**: first edition 1997, second 2004. A 2019 printing changes "evoked" to "earned" (1:7) and adds "[lightly]" at 4:34, with a completely rewritten note — [Yakubovych, ch. 5](https://books.openbookpublishers.com/10.11647/obp.0381.05.pdf).
- **Hamidullah (French)**: the King Fahd Complex revised it while he was alive and without him; in 1989 he published an open letter objecting, including to "Allah" replacing "Dieu" — [Yakubovych, ch. 4](https://books.openbookpublishers.com/10.11647/obp.0381.04.pdf).

**Same name, different text today [measured]**

| Translation | Compared | Verses with different words |
|---|---|---|
| Hilali-Khan | QuranEnc vs Tanzil | 3,020 (48.4%) |
| Isa García (Spanish) | QuranEnc vs Quran.com | 2,838 (45.5%) |
| Saheeh International | QuranEnc vs Tanzil | 1,125 (18.0%) |
| Indonesian Ministry | QuranEnc vs Quran.com | 513 (8.2%) |
| Bubenheim & Elyas (German) | QuranEnc vs Tanzil | 148 (2.4%) |
| Hilali-Khan | QuranEnc vs Quran.com | 116 (1.9%) |
| Yusuf Ali | Quran.com vs Tanzil | 17 (0.3%) |
| Saheeh International | QuranEnc vs Quran.com | 5 (0.1%) |

Sources: [QuranEnc CSVs](https://quranenc.com/api/v1/translations/list/), [Tanzil translations](https://tanzil.net/trans/), [Quran.com API](https://api.quran.com/api/v4/resources/translations).
- Examples: Saheeh 1:7 "earned" (QuranEnc) vs "evoked" (Tanzil); 78:33 "young women [companions]" (QuranEnc v1.1.2) vs "full-breasted [companions]" (Quran.com and QuranEnc v1.1.0). Hilali-Khan 1:1 "Most Gracious" (QuranEnc) vs "Most Beneficent" (Tanzil).
- Tanzil's copies are dated snapshots: Saheeh April 2011, Hilali-Khan December 2010, Yusuf Ali May 2013 — [en.sahih log](https://tanzil.net/trans/log/en.sahih), [en.hilali log](https://tanzil.net/trans/log/en.hilali), [en.yusufali log](https://tanzil.net/trans/log/en.yusufali).
- One name can cover two texts: QuranEnc's two Chinese entries both credit Ma Jian (Makeen), yet 55% of verses differ, one being "reviewed by Muhammad Sulaiman and other language experts" **[measured]** — [QuranEnc list](https://quranenc.com/api/v1/translations/list/).

**QuranEnc versioning**
- The API list gives `version` and `last_update` per translation (e.g. english_rwwad 1.0.22, 9 Dec 2026). The version is also in the file name and CSV header, with a "check for updates" URL and "please don't remove this information" — [API list](https://quranenc.com/api/v1/translations/list/), [API docs](https://quranenc.com/en/home/api/).
- Re-publishing terms: no modification, addition or deletion; credit publisher and source; state the version number; report notes to the source; update to the latest version; no inappropriate advertisements — [QuranEnc About](https://quranenc.com/en/home/about).
- Some translations are explicitly altered: many descriptions say "developed under the supervision of Rowwad Translation Center. The original translation is available for … evaluation, and continuous development" — [API list](https://quranenc.com/api/v1/translations/list/).
- Older CSVs could still be downloaded by changing the version in the URL (undocumented, may stop) — [example v1.0.21](https://quranenc.com/downloads/csv/english_rwwad_v1.0.21-csv.1.csv).
- Rowwad English: v1.0.20 (21 Oct 2026) to v1.0.22 (9 Dec 2026) changed words in 1,175 verses; v1.0.0 to v1.0.22 changed 1,770 (28%) **[measured]** — [v1.0.20](https://quranenc.com/downloads/csv/english_rwwad_v1.0.20-csv.1.csv), [v1.0.22](https://quranenc.com/downloads/csv/english_rwwad_v1.0.22-csv.1.csv).
- Updates can introduce errors: Rowwad 2:84 in v1.0.15 read "while bearing and you bear witness t…"; it was later fixed **[measured]** — [v1.0.15](https://quranenc.com/downloads/csv/english_rwwad_v1.0.15-csv.1.csv).
- Saheeh v1.1.1 to v1.1.2 (same day) renumbered all 1,613 footnoted verses with no change of words. Numbering now starts at [2] **[measured]** — [v1.1.1](https://quranenc.com/downloads/csv/english_saheeh_v1.1.1-csv.1.csv).

**Quran.com versioning**
- The v4 translations list returns only id, name, author, slug, language and translated name: no edition, version or date — [API](https://api.quran.com/api/v4/resources/translations). Some authors are "Unknown" or just "Korean", "Czech".
- Quran Foundation now has Content Sync: a sync token returns row changes, invalidations, deletes and full snapshots; clients should sync at least every 7 days — [docs](https://api-docs.quran.foundation/docs/tutorials/content-sync/getting-started/).

**Audio drift [measured]**
- QuranEnc's Rowwad English audio carries embedded edit dates from 5 Jan to 4 May 2026, before the October-December 2026 text revisions. 24 of about 85 sampled files are for verses whose words changed after v1.0.15 (March 2024) — [example 2:45](https://d.quranenc.com/data/audio/english_rwwad/002045.mp3). The API docs give no text version for the audio — [API docs](https://quranenc.com/en/home/api/).

### Inferences
- Identity should be Translator → Edition (publisher, year, ISBN) → Text version (immutable) → Audio recording, and each recording should be bound to the exact text version that was read.
- When upstream updates, never overwrite. Import as a new version, diff it, and flag affected audio as "recorded from an earlier version". Show the text that matches the audio.
- QuranEnc's "update to the latest version" term conflicts with frozen narration. This needs a written agreement or a policy such as showing both versions.
- Hash both the raw text and the "spoken" text (without markers), so footnote renumbering does not trigger false re-recording alerts.

### Gaps
- QuranEnc changelog: not found in the site, API docs or version-check page.
- The audio mismatch was inferred from dates; the recordings were not transcribed.
- No published sentence-level comparison of the 1934 and 1989 Yusuf Ali texts was found.

## 3. Footnotes and bracketed words: encoding and audio

### Takeaway
In QuranEnc's audio, bracketed words are read aloud and footnotes are not. Brackets are part of the translation, but the usual encoding uses the same square brackets for footnote markers, so careless cleaning deletes the translator's words.

### Cited Findings
- QuranEnc returns `translation` with `[n]` markers plus a separate `footnotes` field; `?without_footnotes_symbols=1` strips the markers — [API docs](https://quranenc.com/en/home/api/).
- Quran.com embeds markers as `<sup foot_note=195932>1</sup>` inside the text — [API id 20](https://api.quran.com/api/v4/quran/translations/20).
- 62 of 79 QuranEnc files have footnotes; 17 use square brackets both for note markers and for interpolated words **[measured]** — [QuranEnc list](https://quranenc.com/api/v1/translations/list/).
- Scale **[measured]** from the same files: Saheeh has bracketed words in 3,409 verses and note markers in 1,613. Hilali-Khan has parentheses in 4,681 verses, and 24% of its characters are inside brackets.
- Quran Academy's standard: `( )` for words implied by the Arabic, `[ ]` for words the translator adds, footnotes separate; it warns that translators do not all follow this — [Quran Academy](https://quranacademy.gitbook.io/digital-quran/standards-and-conventions/translation-texts).
- Hilali-Khan's later editions "add explanations in brackets, thereby erasing the line between translation and commentary" — [Yakubovych, ch. 3](https://books.openbookpublishers.com/10.11647/obp.0381.03.pdf). Mohammed criticises the "numerous interpolations", e.g. "holy land (Palestine)" at 5:21 — [MEQ](https://www.meforum.org/middle-east-quarterly/assessing-english-translations-of-the-quran).

**Audio behaviour [measured, by duration, 25 bracket-heavy and 25 bracket-free verses per translation]**

| Audio | Seconds/char, no brackets | With brackets counted | If brackets had been skipped |
|---|---|---|---|
| [english_rwwad](https://d.quranenc.com/data/audio/english_rwwad/002045.mp3) | 0.059 | 0.057 | 0.083 |
| dutch_center | 0.065 | 0.067 | 0.248 |
| vietnamese_rwwad | 0.065 | 0.063 | 0.171 |
| azeri_musayev | 0.100 | 0.102 | 0.276 |
| persian_ih | 0.106 | 0.087 | 0.245 |

- Somali, Assamese, Sinhala and Tagalog show the same pattern: the pace only makes sense if brackets are read.
- Footnotes add almost no time: verses with and without notes run at the same pace in English, French, Portuguese, Tagalog, Dutch and Tamil (e.g. English 0.0583 vs 0.0586 s/char).

### Inferences
- Removing brackets changes meaning and breaks QuranEnc's no-modification term. Reading them without any signal makes the listener think added words are scripture.
- Store three things: the raw source text, a structured form (plain text, interpolation, note reference), and the spoken script given to the narrator.
- Record a narration policy per recording: brackets read or not, footnotes read or not, Bismillah read or not.
- On screen, style bracketed words differently and add an "includes translator's note" indicator where a verse has a footnote.

### Gaps
- Whether the Ibrahim Walk recording of Saheeh reads brackets: not found.
- No published standard for how narrators should handle brackets was found.
- The duration test shows the average pattern, not every file.

## 4. Review, approval, controversy and platform selection policy

### Takeaway
No body approves translations worldwide. Approval is institutional, tied to one theology, and in some countries a legal requirement that also covers audio and digital. A global product needs a written source policy plus per-country availability.

### Cited Findings
**Institutions**
- **King Fahd Complex**: an Academic Council approves or rejects each translation after a report; revisers compare it with the Arabic; translations since 2015 name at least two revisers. Since about 2020 translators must follow al-Tafsīr al-muyassar — [Yakubovych, ch. 4](https://books.openbookpublishers.com/10.11647/obp.0381.04.pdf).
- **QuranEnc / Rowwad / IslamHouse**: states it follows "the methodology of Ahl-us-Sunnah wal-Jamaa'ah", under "specialized bodies and reliable translators"; partners are the Rabwah da'wah office and the Association for Serving Islamic Content in Languages — [QuranEnc About](https://quranenc.com/en/home/about).
- **Al-Azhar**: a publisher claimed Al-Azhar approved Fakhry's translation, but the document only said nothing in it "goes counter to the Islamic Faith"; the author says this standard formula "does not confer special status" — [Mohammed, MEQ](https://www.meforum.org/middle-east-quarterly/assessing-english-translations-of-the-quran).
- **Dar al-Ifta (Egypt)**: asked which translation is correct, it names no approved list and does not blame translators who make an honest attempt — [fatwa 7806](https://dar-alifta.org/en/fatwa/details/7806/the-accuracy-of-the-different-translations-of-the-quran).
- **Indonesia (LPMQ)**: issues certificates (surat tanda tashih) for domestic mushafs, valid two years; it also oversees digital Qurans — [LPMQ Q&A book](https://tashih.kemenag.go.id/uploads/1/2019-12/buku_tanya_jawab_tentang_mushaf_fth.pdf), [LPMQ gallery](https://lajnah.kemenag.go.id/images/pdf/Galeri_inovasi_LPMQ.pdf) (read via search extracts).

**Laws that reach audio and digital**
- **Turkey, Law 7549 (Official Gazette, 4 June 2025)**: Diyanet may examine works published as a Quran *meal* or translation on request or on its own initiative. Courts may, on its application, stop publication, collect and destroy copies, and remove or block online content. Separately, mushafs, mushafs with translation, and Qurans "prepared in audio, visual and electronic media" may not be published without the approval and seal of the Mushafs Inspection and Recitation Board — [Resmî Gazete](https://www.resmigazete.gov.tr/eskiler/2025/06/20250604-1.htm) (Turkish; researcher's translation).
- **Punjab, Pakistan, Act XIII of 2011**: "No translation of the Holy Quran shall be published or recorded without its Arabic text." Recording companies must register and have a specimen checked against the standard copy by a qualified person, who signs a certificate — [WIPO Lex](https://www.wipo.int/wipolex/en/text/497207).
- **Lahore High Court, March 2019**: only registered sites with a Quran Board certificate should display the Quran online; authorities were told to approach app stores — [Dawn](https://www.dawn.com/news/1472290/lhc-orders-blocking-of-unauthentic-religious-stuff). In 2023 the regulator reported blocking 13 sites and 8 apps — [ProPakistani](https://propakistani.pk/2023/02/27/pta-has-blocked-21-unverified-quran-apps-and-websites-in-pakistan/amp/).
- **Malaysia**: publishing Quran text, including apps, needs Home Ministry certification with expert review — [Bernama](https://www.bernama.com/en/news.php?id=2274064) (search extract; the statute PDF timed out).

**Disputed translations (described neutrally)**
- **Ahmadiyya**: Mohammed writes that most Sunni and Shi'ite Muslims avoid acknowledging Muhammad Ali's translation, while Lahori Ahmadis treat it as definitive — [MEQ](https://www.meforum.org/middle-east-quarterly/assessing-english-translations-of-the-quran). Google and Apple removed Ahmadi Quran apps from their Pakistan stores (2018-2020) after regulator orders; they stayed available elsewhere — [BuzzFeed News](https://www.buzzfeednews.com/amphtml/meghara/pakistan-forced-down-ahmadiyya-apps).
- **Muhammad Asad**: reported as banned in Saudi Arabia over creedal issues — [MEQ](https://www.meforum.org/middle-east-quarterly/assessing-english-translations-of-the-quran); Wikipedia dates it to 1974 — [Wikipedia](https://en.wikipedia.org/wiki/The_Message_of_The_Qur%27an). Yakubovych says the Muslim World League first supported and then "completely disavowed" the work — [ch. 3](https://books.openbookpublishers.com/10.11647/obp.0381.03.pdf). Egypt's Dar al-Ifta calls it "one of the best" in English — [fatwa 7806](https://dar-alifta.org/en/fatwa/details/7806/the-accuracy-of-the-different-translations-of-the-quran).
- **Hilali-Khan**: approved by the University of Medina and the Saudi Dar al-Ifta, and criticised for its interpolations — [MEQ](https://www.meforum.org/middle-east-quarterly/assessing-english-translations-of-the-quran).
- **İhsan Eliaçık (Turkey)**: a court banned his translation on Diyanet's application, and the ban was later lifted — [Duvar](https://www.duvarenglish.com/turkish-court-bans-theologian-ihsan-eliaciks-quran-translation-after-diyanets-application-news-61899), [Duvar](https://duvarenglish.com/amp/turkish-court-lifts-ban-on-theologian-ihsan-eliaciks-quran-translation-news-62016).

**Platform policy**
- **Quran.com**: no published selection criteria found. Since January 2026, users can report a translation error per verse; reports go to the provider if it is a partner, otherwise they are reviewed internally — [Quran.com](https://quran.com/product-updates/new-translation-feedback-feature).
- **Tanzil**: accepts submissions of an "authentic translation"; its list mixes Sunni, Shia, academic and reformist translators (e.g. Edip Yüksel, Makarem Shirazi, Krachkovsky) — [Tanzil](https://tanzil.net/trans/).
- **Apple** guideline 1.1.5 bars "inaccurate or misleading quotations of religious texts" — [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/).

### Inferences
- "Known source" should be defined in writing: named translator, named publisher, verifiable edition, and a stated reviewer. Show that evidence to users instead of a "verified" badge, because approval by one body is rejection by another.
- Do not rank or judge schools of thought in the UI. State the publisher's own methodology.
- A translation-only listening mode appears to conflict with the Punjab rule, and Turkey's rule covers audio Qurans. Get legal advice before targeting those markets.
- Availability should be configurable per country and per edition.

### Gaps
- Whether these laws are enforced against foreign streaming services: not found.
- Bangladesh Islamic Foundation approval process for translations: not found.
- Google Play rule specific to religious texts: not searched.
- No primary source found for a 1920s Al-Azhar ban of Muhammad Ali's translation.

## 5. Status of a translation, term consistency and labelling

### Takeaway
Mainstream bodies agree a translation is a human rendering of meanings, not the Quran. The product should say so wherever translation audio plays, and should always name the translator.

### Cited Findings
- International Islamic Fiqh Academy, Resolution 242: a translation "is not considered Quran in itself by the consensus of all Muslims"; translations are "the words of humans … not free from error", and prayer performed with them is void — [IIFA](https://iifa-aifi.org/en/49694.html).
- Dar al-Ifta: a translation "is not the Quran, does not carry its rulings" — [fatwa 22168](https://dar-alifta.org/en/fatwa/details/22168/translating-the-meanings-of-the-quran-in-verse).
- QuranEnc prints a standing note that "a translation cannot be error-free" and invites comments beside each verse; its CSV header says "Translation of the meanings of the Noble Qur'an" — [QuranEnc API page](https://quranenc.com/en/home/api/).
- QuranEnc's audio files are tagged "Explanation of the meanings of the Noble Quran in the English language" **[measured]** — [sample file](https://d.quranenc.com/data/audio/english_rwwad/001002.mp3).
- Translators choose terms on principle: the Saheeh team rejected heavy Arabic terminology and kept only some basic terms such as Allāh and zakāt — [Yakubovych, ch. 5](https://books.openbookpublishers.com/10.11647/obp.0381.05.pdf) — while Hilali-Khan moved from "offer the prayer" (1977) to "perform Aṣ-Ṣalāt" (1996) — [ch. 3](https://books.openbookpublishers.com/10.11647/obp.0381.03.pdf).

### Inferences
- Wording is an editorial position, so mixing even two editions of the same translator breaks consistency.
- Gaps must never be filled from another translation. If a verse is missing, say so or withhold the surah.
- Suggested label: "Translation of the meanings of the Quran, [translator], [edition], read by [narrator]". Avoid calling the narrator a reciter of the Quran.

### Gaps
- No study measuring term consistency within a translation was found.

## 6. Arabic text integrity, sajdah, Bismillah and structure counts

### Takeaway
Tanzil and Quran.com's Uthmani text are the same characters. The King Fahd Complex encoding is the same scripture in different code points, so the two must never be compared or searched as raw strings. Sajdah and ruku counts differ between datasets.

### Cited Findings
- **Tanzil's verification**: extraction from several sources and comparison; rule-based checks for grammar and recitation; manual check against the Medina Mushaf with a checksum "for each letter and diacritic" — [Tanzil project](https://tanzil.net/docs/tanzil_project).
- Known causes of errors in older digital texts: missing diacritics added by hand, script conversion, and limited encodings — [Tanzil project](https://tanzil.net/docs/tanzil_project).
- Even Tanzil has corrections: v1.1 (Feb 2021) split بَعْدَمَا into two words in 2:181, 8:6 and 13:37, and fixed 12:39 and 12:41 to match the Medina Mushaf — [Tanzil updates](https://tanzil.net/updates/).
- Tanzil's licence allows verbatim copies only ("changing it is not allowed") and requires credit and a link — [Tanzil licence](https://tanzil.net/docs/text_license).
- Quran.com `text_uthmani` equals Tanzil Uthmani v1.1 in all 6,236 verses once Tanzil's Bismillah prefix and outer spaces are removed; 110 Quran.com verses have stray outer spaces, e.g. 2:1 **[measured]** — [Quran.com](https://api.quran.com/api/v4/quran/verses/uthmani), [Tanzil](https://tanzil.net/download/).
- The King Fahd (QPC) encoding differs in code points: sukun is U+06E1 instead of U+0652, tanween has separate forms, and Quran.com's `text_qpc_hafs` appends the verse numeral. None of 1,073 verses compared matched QuranEnc's Arabic exactly **[measured]** — [Quran.com sample](https://api.quran.com/api/v4/verses/by_chapter/2?fields=text_qpc_hafs), [QuranEnc sample](https://quranenc.com/api/v1/translation/sura/english_saheeh/2).
- The King Fahd Complex publishes a version number and SHA-256 for each developer download, including Hafs, Warsh and Shu'bah — [KFGQPC developer platform](https://qurancomplex.gov.sa/quran-developer-platform).
- **Bismillah**: it is verse 1 only in al-Fatiha. Tanzil places the others on the same line as verse 1 of each surah — [Tanzil note](https://tanzil.net/docs/a_note_on_bismillah). Quran.com's verse 2:1 does not include it **[measured]** — [API](https://api.quran.com/api/v4/quran/verses/uthmani).
- **Sajdah**: Islamweb concludes there are 15. Abu Hanifa excludes the second in al-Hajj (22:77); al-Shafi'i excludes Sad (38:24); Malik excludes 22:77 and those in suras 53, 84 and 96 — [Islamweb](https://www.islamweb.net/en/fatwa/87125). The Hanafi position is 14 — [SeekersGuidance](https://seekersguidance.org/answers/hanafi-fiqh/how-many-verses-of-prostration-are-in-the-quran/).
- IslamQA lists 15 with 22:77 as the disputed one — [IslamQA](https://islamqa.info/en/answers/5126). One Hanafi answer places the Sad prostration at 38:25 rather than 38:24 — [islamqa.org](https://islamqa.org/hanafi/themufti/152775/the-precise-place-of-sajdah-tilawwat-in-surah-saad/).
- Datasets disagree: Tanzil lists 15 — [metadata](https://tanzil.net/res/text/metadata/quran-data.xml). Quran.com numbers 14, with `sajdah_number` null for 22:77, although the ۩ sign is in that verse's text **[measured]** — [22:77](https://api.quran.com/api/v4/verses/by_key/22:77).
- **Structure**: 114 suras, 30 juz, 240 rub (60 hizb), 7 manzils, 604 pages, 556 rukus in [Tanzil](https://tanzil.net/res/text/metadata/quran-data.xml). Quran.com's last ruku number is 558 **[measured]** — [114:6](https://api.quran.com/api/v4/verses/by_key/114:6).

### Inferences
- Model Bismillah as its own playable item per surah (none for surah 9), not as part of verse 1. This prevents double playback and settles whether the translator's Bismillah is read.
- Store sajdah as a list with a "disputed by" field, not a yes/no flag.
- Check Arabic at build time against a pinned file hash plus a hash per verse.
- Since Quran.com's text matches Tanzil's, keep Tanzil's notice with it unless a lawyer says otherwise.

### Gaps
- No independent published audit comparing the major Unicode Quran encodings was found.

## 7. Technical integrity patterns

### Takeaway
Hashes, versions and sync feeds exist in pieces. No project found combines edition, text version, audio and reviewer in one public, signed manifest.

### Cited Findings
- **File hashes and versions**: KFGQPC publishes SHA-256 per file — [KFGQPC](https://qurancomplex.gov.sa/quran-developer-platform).
- **Public per-verse change log**: Tanzil shows before/after text for each translation — [example](https://tanzil.net/trans/log/en.yusufali).
- **Change feed**: Quran Foundation Content Sync has row-level creates, updates and deletes plus full snapshots that replace local rows — [docs](https://api-docs.quran.foundation/docs/content_apis_versioned/4.0.0/resources-sync/).
- **Terms on presentation**: Quran Foundation requires that "the text of the Quran is not modified in any way" but treats playback-speed changes as presentation — [developer terms](https://api-docs.quran.foundation/legal/developer-terms/).
- **Two-party certification**: a King Saud University patent (US 12,299,145, granted 13 May 2025) has one trusted party audit the file, hash it by chapter or page, and a second party sign and timestamp it — [Google Patents](https://patents.google.com/patent/US12299145).
- **Academic work**: a 2017 IEEE Access survey covers digital Quran integrity — [DOAJ](https://doaj.org/article/e08e28844cd848eaac721178fadeed24); a 2020 paper proposes hash tables per verse comparing SHA-256 and RIPEMD-160 — [DOAJ](https://doaj.org/article/d2548039456f40009c3cdfb4eda66692) (search extracts only).
- **Human check of recordings**: Punjab's Act requires a qualified person to compare a specimen recording with the standard copy and sign a certificate — [WIPO Lex](https://www.wipo.int/wipolex/en/text/497207).
- **Error reporting**: QuranEnc's API accepts a note per verse with the translation version attached — [API docs](https://quranenc.com/en/home/api/).

### Inferences: suggested safeguards mapped to observed failures

| Failure seen | Safeguard |
|---|---|
| Same name, different edition | Edition and version in the ID; show both to users |
| Text revised after recording | Bind audio to an immutable text version; flag on upstream change |
| Merged passage repeated per verse | Segments with start and end verse; scan imports for adjacent duplicates |
| Missing row shifts verses | Import by key; reject unless coverage is exactly 6,236 |
| Blank or duplicated verse | Automatic checks before publishing |
| Brackets lost in cleaning | Keep raw text; structured parse; diff after parsing |
| Wrong file on a verse | Second listener follows the text; compare duration with text length; speech-to-text as an alarm only |
| Silent edits | Per-verse hashes, append-only history, two approvals, public errata page |

- A provenance record per edition could hold: translator, publisher, year, ISBN, source URL, upstream version, retrieval date, file hash, licence, reviewer, numbering scheme, and bracket and footnote policy.
- Speech-to-text used for checking does not create audio, so it should not breach a "no AI audio" rule. Confirm this with the product owner.

### Gaps
- No evidence found that Quran.com or QuranEnc publish checksums or signatures for translations.
- No published method for checking translation narration against text was found.
