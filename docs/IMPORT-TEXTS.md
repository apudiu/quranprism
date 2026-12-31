# Importing the text of a translation

What a file has to look like, and what happens to it. The rules behind it: `docs/prd/translation.md` and [ADR 0002](decisions/0002-translation-integrity.md). All words in the examples are invented.

## The files

| Kind | From |
|---|---|
| CSV and XML of QuranEnc | their page of a translation, as downloaded |
| our own CSV | a publisher who sends something else: somebody puts it into this form **without changing a letter**, and keeps what was sent with the permission |

UTF-8 only, 20 MB at most. A file that is anything else, lacks an Ayah, has one twice or cannot be read exactly is refused as a whole; the answer names the lines and Ayahs. Also refused: an Ayah that holds nothing but the sign of a note, and in XML a comment or an instruction between the texts. What is repeated from a file is cut after 200 characters, and says so. Nothing is ever repaired: change nothing in a publisher's file, ask the publisher.

### Our own CSV

```csv
# id: balo-kemi
# title: The meanings of nothing
# language: fr
# version: 2nd edition
# released: 2026-01-10
surah,ayah_from,ayah_to,text,notes
1,1,,"Balo zumi [fe] tar.",
1,2,,"Balo ""zumi"" fe[1], tar.","[1] Balo zumi.
 It goes on here."
1,3,4,"Gosume pidara.",
1,5,,Belu konari.,
```

- The lines with `#` stand at the top. `id`, `title`, `language` (its tag), `version`, `released` (a day) and `url` are read, the others are only kept. `version` and `released` may be said at the upload instead.
- The header stands exactly like this. `ayah_to` is empty, or the last Ayah of a passage that the translator joined, whose text is there once.
- A field with a comma, a quotation mark or a line end stands in quotation marks, and a quotation mark in it twice (RFC 4180). A blank or a line end within a field is part of the text and stays.
- The sign of a note is `[1]` in the text and in front of its note, once in each. Words that the translator added stand in square brackets. Everything else in brackets, every other sign or number that could lead to a note, a sign without a note and a note without a sign are asked about.

### Another way of counting the Ayahs

An Edition whose `numbering` is not `standard` needs a table before its text (`TRA-13`): which of our 6,236 Ayahs each of its Ayahs is.

```csv
surah,ayah,standard_surah,standard_from,standard_to
1,1,1,1,2
1,2,1,3,3
```

Every Ayah of the publisher and every one of ours is in it exactly once. One of theirs may be several of ours. Several of theirs for one of ours cannot be said: we would have to join two texts to one that nobody published. Whoever makes such a table shows its source in the task or the permission.

## What happens

1. `POST /v1/admin/editions/{id}/text-versions` with the file as the body. It is stored as received; the very same file a second time changes nothing and says so (`already_there`).
2. A job reads it. After that the text version is `checking`, `refused` with its `problems`, or, when there is nothing to ask, `building`. A job that cannot finish tries eight times and then ends the version with the reason. From here on `…/segments?surah=` gives the text, at first as received (`made: false`).
3. In `checking` a person answers every finding with a reason (`ADM-17`). Nothing is suggested. Findings of the same pattern can be answered together by whoever says how many there are. An answer can be changed until step 4.
4. `…/complete` ends the questions, and a job makes the text from the original and the answers: `draft`. From then on nobody can change a letter, an answer, or what it is made of.
5. **A person compares each Surah with the publisher's own page or book** (S81), since no program sees that a row was lost and the others moved up, or that two neighbours changed places. `…/surahs` gives for each its Ayahs, its length beside that of the Arabic, the Ayahs that stand out, and those to compare: the first, the last, and one for each 50 that the server drew. `…/surahs/{surah}/comparison` takes `same` or `not_same` and with what it was compared. `not_same` ends the version. In a newer version of the Edition only the Surahs are open whose words changed.
6. `…/publish` names all that is missing, or publishes it. That does not change which version a Surah is served with. The Edition is published after its text, and is refused without one (`edition.text`).

| Finding | The question |
|---|---|
| `identity` | is this the text that the Edition stands for? With a few Ayahs of it. Not asked again for the same publisher's id |
| `version` | another text has the same version number |
| `language` | it does not look like the language of the Edition |
| `round_brackets` | are words in round brackets added by the translator, or part of the text? Once for the whole file |
| `joined` | several Ayahs with the same text: one passage, or repeated? If one, which Ayahs, and whose text when a byte differs |
| `reading` | a bracket, a number or a sign that could be more than one thing: what is each? Or the pieces themselves, which have to be the text to the last byte. A printed number that is not that of its Ayah (`other_number`) is answered by itself, for each Ayah |
| `markup`, `characters` | something that a listener would see as it is, such as `<b>` or an invisible character |
| `script` | an Ayah without any letter, or in other letters than the rest of the file |
| `copy`, `shifted`, `length` | the words of another Ayah, a stretch that seems to be one Ayah off, far too short or too long |

If the text itself is wrong, refuse it and ask the publisher. A corrected file is a new version, and `…/comparison?before=` shows what changed.

Each night all drafts and published texts are computed anew from their pieces and compared with their fingerprints, each by the rules that it was made by (`rules`). One that differs is withdrawn at once, with the reason in the audit log and an error `a text is not as it was imported and is withdrawn` in the log. Do not mend it by hand: find out what changed it, restore the table `segments` from a backup, and publish it again, which checks everything first.
