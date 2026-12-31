# C4: review (being written)

Seen through the API up to `published`, with invented texts, in files whose only question was `identity`:

- `texts/parse.go:85` a sign of a note that the pattern does not know becomes the translator's words and is read aloud, without a finding: `[1,2]`, `[1-3]`, `[1.]`, and `[1]` with a no-break space or a mark of direction inside.
- `texts/parse.go` a note whose sign is nowhere in the text: no finding.
- An Ayah, or a whole Surah, in the letters of another script: no finding.
- A wrong number printed in front (`254.` before 2:255): no finding, also when all others are right and are answered together; it is stored as text and read aloud.
- A text of `-` or `…` in a short Ayah: no finding.
- A text that is only `[1]`: `building` for ever, nobody is told why.
- `texts/csv.go` `no_number` repeats the field: words of a translation in the audit log, where the purge leaves them; 19 MB of it make answers of 40 to 88 MB.
- `INSERT` of a version that is `published` at once, without segments, passes the database.
