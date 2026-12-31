# Review of A2: admin pages for the texts of translations, at `afdce42`

**Verdict: merge after findings 1 to 4 are mended.** No case of a wrong mark, a wrong receiver of an answer, a changed letter or a slip that publishes or refuses was found. Tried against the real API, worker and file store, in Chrome and WebKit, with invented texts.

## To mend before the merge

1. **"Nothing is missing. It can be published." where it cannot** (`apps/admin/src/lib/catalog/ground.ts:42`, `lacksOfBoth`). It does not know of a permission that counts only while our text is the newest one (`only_while_text_is_latest`). Version 1 beside a newer version 2: the page is green, "Publish" answers "No permission in force allows its text to be shown", and both sentences stand one below the other. A text that is published in that state gets no word that listeners do not get it (the database says: not covered).
2. **Some questions can never be opened or answered.** The page always sends the `pattern` (`questions.ts`, `questionHref` and `findQuestion`), the API takes 400 characters at most and answers 422. One Ayah with three long HTML tags (475 characters) is enough: "We could not load this". The text can then only be refused. Either the API takes longer ones, or the page asks by something else.
3. **"Listeners can open the note there"** (`questions.en.ts:156`) stands beside "The sign of a note" also where the question says "no note has this number", and for `*`, `²` and `(6)` without notes. The draft then holds a sign that opens nothing. Say it only where a note with that number is there.
4. **"Up to the next bracket"** (`questions.en.ts:183`): the sign of a note such as `[1]` does not end it. `zu [ba lo[1] re do`, answered with "added", makes ` re do` added words too. Say that signs of notes do not count, or mark what will be added.

## Smaller

5. A right taken away while an answer is typed: "Save the answer" makes the form and what was typed vanish. Nothing is saved, and nothing says so (`QuestionPage.tsx`, `Answering`).
6. When the Edition cannot be read, "Before it can be published" stays loading for ever ("This is taking longer than usual"), with no error and no way to try again; a published text then says nothing about whether listeners get it (`TextPage.tsx`, `edition.error` is used nowhere).
7. Two versions beside each other: the same word in the other Unicode form is struck out and underlined and looks the same twice, without an explanation. A passage without any notes that is divided anew shows "Notes: line end, line end, line end".
8. `choices.label`: "The printed number of the Ayah" is the answer to "a printed number that is not the one of this Ayah". Better "A printed number of an Ayah".
9. `inNotes.text`: "It belongs to the note before it" is also offered on the first line of the notes, where there is none before.
10. "This question covers 1 Ayahs. Some of them are shown."
11. "Write the same" takes what was written last in this text, also by somebody else (from reading).

## Wording

| Now | Better |
|---|---|
| Its Arabic lets expect about 208. | From the length of the Arabic, about 208 would be usual. |
| This text is far shorter or longer than its Arabic lets expect. Is it whole, and nothing else beside it? | This text is much shorter or longer than usual for this Arabic. Is it complete, and does nothing else stand in it? |
| Were one wrong, the text would have to be refused and all questions answered anew. | If one is wrong, the text has to be refused, and all questions have to be answered again. |
| Our program reads files in another way by now. | Our program has changed since this file was read. |
| Its commonest words are not those of this language. | The words that come most often are not words of this language. |
| What are all marked places? | What are the marked places? One answer for all of them. |
| 3,000 open questions are alike in what is asked, and not in their text. | 3,000 open questions ask the same, each about another text. |
| Look at these from all over the file first. | Look at these first. They come from all parts of the file. |
| The marked words are the ones we would show. | Marked is what your answer is about. |
| This text takes no comparison now. | This text cannot be compared now. |
| Whose text counts for 2:30-31? | Which text shall listeners get for 2:30-31? |
| So many questions (audit log) | Number of questions |

## Seen to be right

- Marks: 44 of 44 questions where the API means them, raw text and notes equal to the last letter, by a script of its own: emoji, signs beyond the first plane, both Unicode forms, all line ends, direction marks, Urdu and Chinese, a sign over 200 characters.
- Each choice of all 12 kinds sends what it says, to the right question. "No, something is wrong" is never sent, and nothing is chosen beforehand. About 120 divisions by hand never lost or doubled a letter.
- Joined Ayahs: after a link is changed, a text that was chosen for the longer passage is not carried over.
- 3,000 at once: nothing without the ticks and the right number; one answered meanwhile gives "look at them again" and an empty form.
- Enter twice, eight times in a hurry, a slow line, a lost answer, Next while it looks or saves, Back, reload, two people, a text refused meanwhile: no double, no wrong and no silent answer, except finding 5.
- Comparing: 12 Surahs of two texts, joined and with another counting: Ayahs, Arabic, raw text and notes belong together. By keyboard through three Surahs. "Not the same" is asked about once more, and Enter there means Cancel. What somebody else saved meanwhile stays.
- A newer version keeps what was compared of the Surahs that did not change. HTML in a text stays text.
- Publishing, withdrawing, refusing: what is missing with its way there, a reason is needed, Enter sends nothing by itself. View only, import only, publish only: right.
- Files: broken, empty, too large (21 MB), UTF-16, the same again, 20 MB, a line cut in the middle and sent again, a worker that stands still.
- Phone, desktop, day and night, 200 percent: nothing runs out of the page. A screen reader gets "Place A [3]" as a mark, and each choice with its hint. What is missing for an Edition and the audit log still work.

## Faults put in

55, one at a time, each taken back. 43 were noticed. Of the 12 that were not, 4 change nothing that can be seen, since another part prevents it: the answer sent to the question shown now, the form kept for the next question (the kit begins a form anew for another record), the number of now instead of the typed one (they were just compared), and the next Surah after a refused one. These 8 are gaps in the tests:

- the finding at this place is another one by now (`isStillSo`, "moved");
- the person went elsewhere while the next question was looked for (`goOn`, `isStillHere`);
- a joined passage whose last text itself covers several Ayahs (`ayah_to: last.ayah_to`);
- an Ayah to compare that has no text ("lost" on the page of a Surah);
- "Write the same" of a Surah that was taken over (`same_as`);
- "Publish" for somebody who may publish and not see Sources, while Surahs are open;
- changed notes are never shown beside another version;
- the mapping of the file before is kept when another one is chosen.
