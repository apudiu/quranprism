# C4: review

Slice `work/v1...362e90f`, reviewed by somebody who did not build it, with the built program against a real database, file store and worker. All texts were invented. Faults were put into copies, never into the branch.

**Verdict: not before 1 to 5 are put right.** What is stored is what was in the file, byte for byte, in everything that was tried. What is missing are questions: some texts that are wrong or unclear reach `published` with `identity` as the only one.

## Serious

Each was imported through the API and went as far as `published`, but for 5.

1. **A sign of a note that the pattern does not know becomes the translator's words, without a question** (`texts/parse.go:85`, `bracketed`; then `:250`, where every square bracket is `added`). With the notes `[1]` and `[2]` there: `[1,2]`, `[۱، ۲]`, `[1-3]`, `[1.]`, and `[1]` with a no-break space or a mark of direction inside. The narrator's text is then "balo1,2 zumi".
   A bracket without a letter in it should never be certain.
2. **A note whose sign is nowhere in the text is no question** (`read`, `parse.go`). Text `balo zumi`, notes `[1] fe`: nothing is asked. It is also what would show most of 1. Ask when a note has not exactly one sign.
3. **A wrong number printed in front is no question** (`printedRange`, `parse.go`: a number that is not that of the Ayah counts as none). `254.` before 2:255 is stored as text and read aloud. In a file with a number before each Ayah and one of them wrong, 6,235 were answered at once as `label`, the wrong one was not among them, and the file was published. That number is the best sign of a shifted row there is.
4. **Nothing looks at the letters of a single Ayah or Surah** (`texts/language.go`: only the file as a whole). A French file with 2:255 in Arabic letters has no finding, nor one with a whole Surah in them (0 of 180 tries). More than half of the letters of an Ayah in a script that is not the Edition's should be a question.
   **A text without any letter** is taken as a text too: `-` at 108:2 and `…` at 112:2 were published. `length` sees them only where the Arabic is long (129 of 180).
5. **A text that is nothing but the sign of a note hangs for ever.** `[1]` at 108:2 with its note: no finding, then `Build` fails with "nothing left to read" (`texts/segment.go:80`), the job tries again up to 25 times and then each night, and the version stays `building` with an empty `reason`. `Find` has to see it, or `buildText` (`import.go`) has to refuse with that reason.

## Middle

6. **Words of the translation stay in the audit log after a purge** (`SRC-19`). Seen after a purge that said it was done: an answer with `runs` (`findings.go`, `text_finding.answer`), and `no_number` (`texts/csv.go`, `address`), which repeats the field when columns are exchanged.
7. **What a file says is repeated without a limit.** 19 MB where a number belongs: the version, and with it each list of versions, is an answer of 40 to 88 MB, a row of the audit log has 44 MB, and worker and API went from about 100 to 680 and 590 MB. The same for the name of an element in XML, a mapping (1 MB back), and `title` and `version` of a good file (14 MB, `checking`). Cut each to some hundred characters.
8. **With `runs` a person can make a whole sentence a `note` or a `label`** (`checkRuns`, `texts/segment.go`): "quxotari vemizola [fe] " as `note` is taken, and nobody reads it any more. Allow in a `note` or `label` only what can be a sign.
9. **The database takes a version that is `published` from the start** (migration: the trigger looks at UPDATE and DELETE, not at INSERT). `INSERT … 'published', passed_at, segment_count = 6236` as a user without ownership works, with no segment. The check of the night withdrew it. A new row should be `importing`.
10. **A processing instruction inside a text is left out in silence** (`texts/xml.go`: no case for `xml.ProcInst`): `balo <?lost korimanta fe?>zumi` gave the same text as without it. Refuse it, as a comment is refused.

## Small

- **For whoever changes the rules later:** `Verify` computes the stored text with the rules of today, so another shape of bracket in `bracketOf` would withdraw every version that has it in the first night. `memory/catalog-rules.md` says that texts that are made keep what they have (from reading, not tried).
- `(2)` at the beginning of a line in a block of `[1]` notes stays a part of note 1, and `(2)` in the text falls under the one answer for round brackets.
- `{ }`, `〔 〕`, `【 】` and `﴿ ﴾` are plain text without a question.
- A note beside the sign `*` is not kept, and nothing says so to whoever answers.
- What owns the tables can switch the triggers off; no document says that the program should be another user in production. In development it is even a superuser.

## Files that are wrong in a quiet way

Lengths that follow the Arabic loosely (standard deviation of the logarithm 0.15 / 0.25 / 0.35), 60 files each; the slice's own test texts follow it much more closely than people write.

| Wrong | New finding, of 60 |
|---|---|
| one text twice, neighbours | 60 / 60 / 60 |
| one text twice, far apart | 51 / 49 / 52 |
| only the notes one row off | 60 / 60 / 60 |
| a lost row, closed up after 30 Ayahs | 58 / 53 / 45 |
| a lost row, closed up at the end of the Surah | 44 / 42 / 33 |
| two neighbours exchanged | 2 / 2 / 3 |
| two far ones exchanged | 3 / 3 / 4 |
| a Surah of another text in the same language | 0 / 1 / 0 |
| a text cut off in the middle | 0 / 0 / 0 |

A program cannot see most of the last four. **But nothing shows them to a person either**: no operation gives counts or lengths for each Surah, and before `draft` only the texts of findings can be read. So A1 needs a page with the Arabic beside the text, and it should be a step that is confirmed before publishing. `identity` asks whether this is the right text and shows no text: give it some Ayahs.
