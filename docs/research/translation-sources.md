# Translation sources: licences and audio

Checked 2026-12-31. Terms change often; re-check before relying on a line. Not legal advice. Product rules drawn from this are in `prd/sources.md`; the data model is in ADR-0002.

**Confirmed** = checked directly against the source, or measured on downloaded files. **Reported** = read once or measured once, not double-checked.

## Text licences

| Source | Allows | Conditions | Status |
|---|---|---|---|
| [Tanzil](https://tanzil.net/docs/text_license) Arabic text | Any website or app, verbatim copies | Don't change it, credit, link, keep notice | Confirmed |
| [Tanzil](https://tanzil.net/trans/) translations | Non-commercial use | Its copies are old snapshots; not used by us | Confirmed |
| [QuranEnc](https://quranenc.com/en/home/about) | Download and republish | No changes; credit publisher and source; state version; report notes; **update to latest version**; no inappropriate ads. Says nothing about audio | Confirmed |
| [Quran Foundation API](https://api-docs.quran.foundation/legal/developer-terms/) | Apps, including ones taking donations | Text kept longer than a week only through weekly sync; **audio may be streamed but not rehosted**; delete everything if terms end (30 days' notice) | Confirmed |
| King Fahd Complex [text](https://web.archive.org/web/20250429140854/https://dm.qurancomplex.gov.sa/rights/) and [audio](https://web.archive.org/web/20250730204114/https://qurancomplex.gov.sa/en/sounds/) | Free use in apps and websites | Known only from archived pages; missing from the new site | Reported |
| [The Clear Quran](https://theclearquran.org/copyright) | Nothing without written consent | — | Reported |
| [Diyanet](https://acikkaynakkuran-dev.diyanet.gov.tr/) (Turkish) | States it does not share digital content with companies or developers | — | Reported |

- No source grants the right to **record** a translation. That always needs a letter.
- Quran.com and Tanzil Arabic are identical in all 6,236 Ayahs once Tanzil's Bismillah prefix is separated. Confirmed.
- Pickthall's 1930 English text is out of copyright in the US and most countries. Reported.

## Same name, different text

| Text | Compared | Ayahs with different words | Status |
|---|---|---|---|
| Isa García (Spanish) | QuranEnc / Quran.com | about 46% | Confirmed |
| Rowwad English | v1.0.20 / v1.0.22 | about 1,177 Ayahs | Confirmed |
| Hilali-Khan (English) | QuranEnc / Tanzil | about 48% | Reported |
| Saheeh International | QuranEnc / Tanzil | about 18% | Reported |

## Joined Ayahs

| Text | Ayahs in joined passages | Longest |
|---|---|---|
| Diyanet (Turkish) | 1,409 | 12 |
| Suat Yıldırım (Turkish) | 1,043 | 10 |
| Quraish Shihab (Indonesian) | 712 | 7 |
| Muhammad Saleh (Uyghur) | 430 | 7 |

Counts reported; the Diyanet repetition at 2:26–27 confirmed.

## Human-read translation audio

Nobody has listened to these. "Per Ayah" means separate files exist.

| Language | Best recording found | Per Ayah | Terms |
|---|---|---|---|
| English | Rowwad text ([QuranEnc](https://quranenc.com/en/audio)) | Yes | QuranEnc |
| English | Saheeh International, Ibrahim Walk ([EveryAyah](https://everyayah.com/data/English/Sahih_Intnl_Ibrahim_Walk_192kbps/)) | Yes | None found |
| French | Rachid Maach (QuranEnc) | Yes | QuranEnc |
| Chinese | Ma Jian revised by M. Sulaiman (QuranEnc) | Yes | QuranEnc |
| Persian | `persian_ih` (QuranEnc) | Yes | QuranEnc |
| Portuguese, Dutch, Azerbaijani, Tagalog, Vietnamese, Assamese, Sinhala, Somali | QuranEnc | Yes | QuranEnc |
| Urdu | Shamshad Ali Khan ([EveryAyah](https://everyayah.com/data/translations/)) | Yes | None found |
| Russian, Turkish | [AlQuran Cloud](https://alquran.cloud/terms-and-conditions) | Yes | Personal and educational use |
| Bangla | Muhiuddin Khan, read by Sharif Bayzid ([Greentech](https://web.archive.org/web/20251007222027/https://gtaf.org/blog/bangla-audio-quran-translation/)) | Not stated | Not found |
| Spanish | Abu Mujahid Fletcher ([IslamInSpanish](https://www.islaminspanish.org/coran-mp3)) | No | Paid product |
| German, Indonesian, Hindi | Nothing usable | — | — |

- AI-read Quran translations are already on sale ([example](https://www.audiobooks.com/audiobook/meaning-of-the-glorious-quran/886088)), so human voice must be confirmed in writing.
- Recording a full translation takes roughly 17–25 finished hours. At audiobook rates that is about 5,000–10,000 USD; the rate behind this is from 2013, so expect more.

## Arabic audio

Quran Foundation lists 12 per-Ayah recitations: Abdul Basit (murattal, mujawwad), as-Sudais, al-Shatri, ar-Rifai, al-Husary (plain, muallim), Alafasy, al-Minshawi (murattal, mujawwad), ash-Shuraym, al-Tablawi. The old open API is deprecated; registration is required.

## Sajdah

Tanzil marks 15. The Hanafi school does not count 22:77 and the Shafi'i school does not count 38:24; the Maliki school leaves out more ([Islamweb](https://www.islamweb.net/en/fatwa/87125)). Quran.com numbers only 14 but prints the sign on 15.

## Other apps

- Greentech's Al Quran app already plays up to three reciters per Ayah. Users complain that they [can't set the order](https://feedback.gtaf.org/p/01a08dea-6d7e-700a-92e0-a5e1812b4919), that [clips run into the next Ayah](https://feedback.gtaf.org/p/01a08de7-184b-730d-8f25-a8a48721c363), and that [translations are quieter than the Arabic](https://feedback.gtaf.org/p/01a08def-0370-73bb-9c83-6718000222f1).
- iPhone home-screen web apps have a reported background-audio bug: [WebKit 261858](https://bugs.webkit.org/show_bug.cgi?id=261858).
- Countries with rules on online or audio Qurans: [China](https://www.cac.gov.cn/2021-12/20/c_1641594960049078.htm), [Türkiye](https://www.resmigazete.gov.tr/eskiler/2025/06/20250604-1.htm), [Punjab, Pakistan](https://www.wipo.int/wipolex/en/text/497207), Malaysia.
