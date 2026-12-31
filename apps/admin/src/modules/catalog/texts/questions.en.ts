import { message } from "@qp/ui";

import { words as catalog } from "~/lib/catalog/words.en";

export const words = {
  title: "Questions",
  one: "Question",
  together: "Answer together",
  toText: "Back to the text",
  toList: "All questions",
  cancel: "Cancel",

  intro:
    "Each question names a place that the program cannot decide. It proposes nothing: look at the text, and ask the publisher when you are not sure.",
  notRead: "The file is still being read. Its questions come after that.",
  none: "Nothing was unclear in this file, so nothing was asked.",
  over: "The questions are over. No answer can be changed any more.",
  noRight: "You can see the questions, and not answer them.",
  left: message<{ open: string; all: string }>("{{ open }} of {{ all }} are open"),
  allAnswered:
    "Every question is answered. As long as you do not end them, answers can be changed.",

  kindsTitle: "By kind",
  listTitle: "One by one",
  question: "Question",
  open: "Open",
  all: "All",
  place: "Place",
  answer: "Answer",
  answeredBy: "Answered by",
  isOpen: "Open",
  anyKind: "Every kind",
  anyAnswer: "Open or answered",
  answered: "Answered",
  kind: "Kind",
  state: "State",
  surah: "Surah",
  anySurah: "Every Surah",
  find: "Find a question",
  noQuestions: "There is no question.",
  wholeFile: "Whole file",
  startAnswering: "Answer",
  seeThem: "See them",
  togetherAll: message<{ count: string }>("Answer {{ count }} together"),

  end: "End the questions",
  endTitle: "End the questions?",
  endText:
    "The program makes the text out of the file and your answers. After that no answer can be changed any more, by anybody. If one is wrong, the text has to be refused, and all questions have to be answered again.",
  ended: "The questions are over",
  findingsOpen: "Somebody opened a question again, or one is left. Look at the list.",
  wrongState: "The questions of this text are over. Look at it again.",
  unknownRules:
    "Our program has changed since this file was read. Import the same file again and answer its questions again.",

  // What is asked, by kind. First the name in a list, then the question itself.
  kinds: catalog.texts.questions,
  asks: {
    identity:
      "Is this the text of this Edition, by this translator? Compare the Ayahs below with the publisher’s page or book.",
    version:
      "Another text of this Edition has the same version number. Is this one really another text of the publisher, and not the same one again?",
    language: "This does not look like the language of the Edition. Is it that language?",
    round_brackets:
      "What are the words in round brackets in this file? One answer counts for all of it. The publisher’s preface often says it.",
    joined:
      "The same text stands at several Ayahs. Did the translator join these Ayahs, or write the same words for each of them?",
    reading: "What is each of the marked places?",
    markup:
      "These signs belong to a web page, not to a book. A listener would see them just as they stand here. Did the publisher mean that?",
    characters:
      "These characters are invisible, broken or from another script. They stay in the text just as they are. Did the publisher mean that?",
    copy: "This text has the words of another Ayah. Is that so at the publisher’s too?",
    shifted: message<{ count: string }>(
      "From here on, {{ count }} texts seem to stand at the wrong Ayahs. Compare them with the Arabic and with the publisher’s page. Do they stand at the right Ayahs?",
    ),
    script: "This text has no letter in it, or is in another script than the rest. Is that right?",
    length:
      "This text is much shorter or longer than usual for this Arabic. Is it complete, and does nothing else stand in it?",
  },
  ahead: "They fit the Arabic of the next Ayah better than that of their own.",
  behind: "They fit the Arabic of the Ayah before better than that of their own.",
  coversOne: "This question covers 1 Ayah.",
  covers: message<{ count: string }>("This question covers {{ count }} Ayahs."),
  coversSome: message<{ count: string }>(
    "This question covers {{ count }} Ayahs. Some of them are shown.",
  ),
  saysOfItself: "The file says of itself",
  expectedText: message<{ name: string }>("The Edition is: {{ name }}"),
  expectedLanguage: message<{ language: string }>("The Edition is in: {{ language }}"),
  whyLanguage: {
    named: "The file names another language.",
    script: "It is written in another script than this language.",
    words: "The words that come most often are not words of this language.",
  },
  otherEditions: "Other Editions whose files have the same name",
  otherVersions: "Texts of this Edition with the same version",
  foundTimes: message<{ sign: string; count: string }>("{{ sign }}: {{ count }} here"),
  // The same in a few words, for lists.
  joinedBy: {
    same_words: "the same words",
    contained: "one within the other",
    printed_range: "several numbers printed",
    sign: "only a sign",
    sign_with_notes: "notes beside the sign",
  },
  whyJoined: {
    same_words: "They have the same words.",
    contained: "One text contains the other.",
    printed_range: "The text begins with the numbers of several Ayahs.",
    sign: "At one Ayah there is only a sign that points to another one.",
    sign_with_notes:
      "Beside that sign there are notes. If you join the Ayahs, these notes are in no passage and nobody sees them.",
  },
  whyScript: {
    no_letter: "There is no letter in it.",
    other_script: "It is in another script than the rest of the file.",
  },
  notSame: "They are not the same to the last letter.",
  isSame: "They are the same to the last letter.",
  roundOnlyShown:
    "Marked is what your answer is about. A bracket that is never closed is asked about by itself.",

  // The places of `reading`. What stands there, in plain words.
  placeIs: message<{ name: string; what: string }>("Place {{ name }}: {{ what }}"),
  why: {
    number_without_note: "a number in brackets, but no note has this number",
    number_twice: "the number of a note, and it stands in the text more than once",
    number_at_word: "a number right behind a word",
    bare_number: "a raised number without brackets",
    sign: "a sign that often leads to a note",
    no_words: "brackets without a word in them",
    other_brackets: "words in brackets of another kind",
    open_bracket: "a bracket that is never closed",
    closing_bracket: "a closing bracket that was never opened",
    printed_number: "the number of this Ayah, printed with the text",
    other_number: "a printed number that is not the one of this Ayah",
    note_twice: "in the notes: a number that comes a second time, or too early",
    note_start: "in the notes: a number in other brackets than before",
    note_inside_line: "in the notes: the next number, in the middle of a line",
    note_bare_number: "in the notes: a number without brackets at the start of a line",
    note_without_sign: "a note, but nothing in the text leads to it",
    note_empty: "a note without a word in it",
    notes_without_number: "notes that begin without a number",
  },
  otherNumberCare:
    "A printed number of another Ayah is the best sign that rows have moved. Compare this text with the Arabic, and with the publisher’s page, before you answer.",
  // What can be answered, and what a listener gets then.
  choices: {
    text: {
      text: "Words of the translation",
      hint: "Listeners read it, and hear it read aloud, just as it stands there.",
    },
    added: {
      text: "Words that the translator added",
      hint: "Listeners read them as an addition. Some narrators read them aloud, others leave them out.",
    },
    note: {
      text: "The sign of a note",
    },
    label: {
      text: "A printed number of an Ayah",
      hint: "It is not a word of the translation. Nobody hears it.",
    },
    as_it_is: {
      text: "I have looked at it, and it is so at the publisher’s",
      hint: "Listeners see the note as it stands there.",
    },
  },
  inNotes: {
    note: {
      text: "A new note begins here",
      hint: "Listeners who open this number see the words from here on.",
    },
    text: {
      text: "It belongs to the note before it",
      hint: "Listeners see it in the middle of that note.",
    },
    first: {
      text: "No note begins with it",
      hint: "Listeners see it as words of the notes.",
    },
    as_it_is: {
      text: "I have looked at it, and it is so at the publisher’s",
      hint: "Listeners see the note as it stands there.",
    },
  },
  // What is said of the sign of a note, by whether a note has it.
  opens: {
    note: "Listeners can open its note there. Nobody hears the sign.",
    asked:
      "Listeners can open a note there only if you also say in the notes that a new note begins with it. Nobody hears the sign.",
    nowhere:
      "This Ayah has no note for it: listeners see the sign, and it opens nothing. Nobody hears it.",
    many: "Where a note has this sign, listeners can open it there. Where none has it, they see the sign, and it opens nothing. Nobody hears it.",
  },
  // How far added words go, when a bracket has no partner.
  extent: {
    openTo: message<{ bracket: string }>(
      "Everything from this bracket up to the next one, “{{ bracket }}”, counts as added.",
    ),
    openEnd: "Everything from this bracket to the end of the text counts as added.",
    closingFrom: message<{ bracket: string }>(
      "Everything after the bracket before it, “{{ bracket }}”, up to this one counts as added.",
    ),
    closingStart: "Everything from the beginning of the text up to this bracket counts as added.",
    signs: "The sign of a note and a printed number do not end it.",
    many: "From a bracket that is never closed everything up to the next one counts as added, or to the end. Before one that was never opened, everything from the one before it, or from the beginning. The sign of a note does not end it.",
  },
  addedIs: message<{ name: string }>("Place {{ name }}: all of the marked part counts as added"),
  answers: catalog.texts.answers,
  yes: {
    identity: {
      text: "Yes, it is this text",
      hint: "Listeners get it under the name of this translator.",
    },
    version: {
      text: "Yes, it is another text",
      hint: "Both are kept, with the same version number.",
    },
    language: {
      text: "Yes, it is this language",
      hint: "Listeners who choose this language get this text.",
    },
    markup: {
      text: "Yes, the signs belong there",
      hint: "Listeners see them as they stand here, and a narrator has them in the text.",
    },
    characters: {
      text: "Yes, they belong there",
      hint: "They stay in the text. Listeners may see an empty place or a box there.",
    },
    copy: {
      text: "Yes, it is so at the publisher’s",
      hint: "Listeners get these words at both Ayahs.",
    },
    shifted: {
      text: "Yes, every text stands at its Ayah",
      hint: "Listeners get each of these texts with the Arabic it stands beside here.",
    },
    script: { text: "Yes, it is right", hint: "Listeners get this Ayah just as it stands here." },
    length: { text: "Yes, it is whole", hint: "Listeners get this Ayah just as it stands here." },
  },
  no: "No, something is wrong with it",
  noHint: "Then this file cannot become the text of the Edition.",
  noThen:
    "Nothing can be corrected here. Refuse the text with the reason, and ask the publisher for a corrected file.",
  goRefuse: "To the text, where it can be refused",
  noNotSaved: "This is not saved as an answer. Go to the text and refuse it.",
  notAnswered: "If the text itself is wrong, do not answer.",
  round: {
    added: {
      text: "The translator’s own additions",
      hint: "Listeners read them as an addition. Some narrators read them aloud, others leave them out.",
    },
    text: {
      text: "Part of the translation",
      hint: "Listeners read them, and every narrator reads them aloud, like all other words.",
    },
  },
  earlier: message<{ answer: string }>("For the version before, this was answered: {{ answer }}"),
  joined: {
    joined: {
      text: "The translator joined Ayahs",
      hint: "The text is there once for them together. Listeners hear their Arabic first, and then the text once.",
    },
    separate: {
      text: "Each Ayah has this text by itself",
      hint: "Listeners hear the text again after each of these Ayahs.",
    },
  },
  links: message<{ first: string; second: string }>("{{ first }} and {{ second }}"),
  linkYes: "Belong together",
  linkNo: "Stand by themselves",
  noLinks: "Say of at least two Ayahs that they belong together.",
  whose: message<{ ayahs: string }>("Which text shall listeners get for {{ ayahs }}?"),
  whoseHint: "The texts are not the same to the last letter. Only this one is kept.",
  textOf: message<{ ayah: string }>("The text at {{ ayah }}"),

  byHand: "None of this is right: divide the text by hand",
  byHandHint:
    "Choose a part of the text with the mouse or with Shift and the arrow keys, then say what it is. The rest are words of the translation. Not a letter is changed.",
  notByHand: "Back to the choices",
  textToDivide: "The text",
  thisIs: "The chosen part is",
  nothingChosen: "Choose a part of the text first.",
  pieces: "The text in pieces",
  kindsOf: {
    text: "Words of the translation",
    added: "Added words",
    note: "Sign of a note",
    label: "Printed number",
  },
  stillText: message<{ signs: string }>(
    "These still count as words of the translation, and are read aloud: {{ signs }}",
  ),

  reason: "Reason",
  reasonHint: "How you know it: the page, the preface, who told you. Staff read it in the history.",
  reasonNeeded: "Say how you know it.",
  save: "Save the answer",
  chooseAnswer: "Choose an answer.",
  wasAnswered: message<{ answer: string }>("Answered: {{ answer }}"),
  by: message<{ name: string }>("by {{ name }}"),
  because: message<{ reason: string }>("“{{ reason }}”"),
  change: "Change the answer",
  keep: "Keep the answer",
  meanwhile:
    "Somebody else answered this question while you were at it. It stands above. Nothing of yours was saved: look at both, and save again if yours is right.",
  rightGone:
    "You may not answer questions any more, so this cannot be saved. What you wrote stays here until you leave the page.",
  overMeanwhile:
    "The questions of this text are over by now, so this cannot be saved. What you wrote stays here until you leave the page.",
  moved: "This question is not where it was. It was read again: look at it, and answer again.",
  readBeforeFailed: "The question could not be read again before saving, so nothing was saved.",
  doesNotFit: "This answer does not fit the text:",
  readDifferently:
    "Our program has changed since this file was read. Import the same file again and answer its questions again.",
  cannotShow:
    "A place of this question cannot be found in the text. Nothing can be answered here, since it could be answered for the wrong letter. Tell whoever runs the server.",

  position: message<{ at: string; all: string }>("{{ at }} of {{ all }}"),
  previous: "Previous",
  next: "Next",
  nextOpen: "Next open question",
  arabicFailed: "The Arabic could not be read.",
  received: "Text as received",
  notes: "Notes as received",
  around: "The Ayahs around it",
  aroundNone: "There is no other Ayah beside it.",
  mapping:
    "The publisher counts the Ayahs in another way than we do. The numbers here are ours, so its page can have another number for the same Ayah.",
  noAyah: "It is about the whole file",

  // Many at once (S80)
  togetherIntro: message<{ count: string }>(
    "{{ count }} open questions ask the same, each about another text. One answer counts for all of them. Look at these first. They come from all parts of the file.",
  ),
  looked: message<{ place: string }>("I have looked at {{ place }}"),
  lookedNeeded: "Look at every example first.",
  whatAll: "What are the marked places? One answer for all of them.",
  whatAllHint: "Where only one answer is possible, that one is taken.",
  bothSaid: message<{ text: string; notes: string }>("{{ text }} (in the notes: {{ notes }})"),
  noCommon: "These questions have no answer in common. Answer them one by one.",
  countLabel: "How many questions do you answer with this?",
  countHint: message<{ count: string }>("Type the number of open questions: {{ count }}."),
  countWrong: "That is not the number of open questions.",
  togetherSave: "Answer all of them",
  groupDone: "All questions of this kind are answered",
  togetherDone: message<{ count: string }>("{{ count }} questions answered"),
  notTogether: "These questions are answered one by one, since each can be another case.",
  changed:
    "There are not as many open questions as before. Nothing was saved. These are the ones of now: look at them again.",
};
