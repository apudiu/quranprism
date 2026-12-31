import { message } from "@qp/ui";

export const words = {
  text: "Text of an Edition",
  back: "All texts",
  toEdition: "Back to the Edition",
  toText: "Back to the text",
  cancel: "Cancel",

  find: "Find a text",
  anyState: "In any state",
  edition: "Edition",
  empty: "There is no text yet. One is imported on the page of its Edition.",
  toEditions: "To the Editions",
  oneEdition: "One Edition",

  // Importing (TRA-10)
  importTitle: "Import a text",
  importIntro:
    "The file has to be the one that the publisher gave out, without a single change. It is checked, and nobody hears or reads it before somebody published it.",
  file: "File of the publisher",
  fileHint:
    "CSV or XML as downloaded from the publisher, 20 MB at most. Anything else has to be put into our own CSV form first, without changing a letter.",
  retrieved: "When the file was fetched",
  retrievedHint: "The day on which you got it from the publisher.",
  retrievedFuture: "This day has not come yet.",
  version: "Version",
  versionHint:
    "Only if the publisher names it and the file does not say it. Exactly as the publisher writes it.",
  released: "Released on",
  releasedHint: "Only if the file does not say it. The newest text is the one released last.",
  importAction: "Import",
  mapping: "Table of the Ayahs",
  mappingHint:
    "This Edition counts the Ayahs in another way. The table says for each of its Ayahs which of ours it is. CSV, 1 MB at most.",
  mappingNeeded: "Choose the table of the Ayahs, and wait until it was checked.",
  mappingTaken: "The table was checked and covers every Ayah once.",
  mappingWrong: "The table cannot be used. Correct these lines and choose it again.",
  mappingFailed: "The table could not be checked.",
  uploadNote: "A large file can take some minutes on a slow connection. Keep this page open.",
  already:
    "This very file was imported before. Nothing was added: the text that came out of it is still the only one.",
  toThatText: "To that text",
  textTooLarge: "The file is larger than 20 MB.",
  textEmpty: "The file is empty.",
  uploadBroken: "The file did not arrive whole. Import it again.",
  filesUnavailable: "Files cannot be stored at the moment. Try again in a few minutes.",
  editionState: "This Edition takes no text now: its Source was refused or withdrawn.",
  mappingMissing: "The table of the Ayahs is missing.",
  noImport: "The Source of this Edition is being deleted. No text can be imported any more.",

  // The page of a text
  of: "A text of",
  by: message<{ name: string }>("Translated by {{ name }}"),
  reading:
    "The program is reading the file and looks for everything that is unclear. That takes less than a minute as a rule. This page goes on by itself.",
  building:
    "The program is making the text out of the file and the answers. That takes less than a minute as a rule. This page goes on by itself.",
  hangsImporting:
    "This takes longer than it should. The program tries again by itself, up to eight times in more than an hour. To start it at once, import the same file again: nothing gets lost and nothing is there twice. If that does not help, tell whoever runs the server.",
  hangsBuilding:
    "This takes longer than it should. The program tries again by itself, up to eight times in more than an hour. To start it at once, import the same file again: the answers stay as they are. If that does not help, tell whoever runs the server.",
  importAgain: "Import the file again",

  questions: "Questions",
  questionsNone: "Every question was answered. The questions still have to be ended.",
  questionsLeft: message<{ open: string; all: string }>(
    "{{ open }} of {{ all }} questions are open. Until all are answered there is no text.",
  ),
  questionsWere: message<{ all: string }>(
    "{{ all }} questions were answered. Their answers cannot be changed any more.",
  ),
  questionsWhy:
    "The file can be read in more than one way there. The program never guesses, since a wrong guess would be heard as the words of the translator.",
  answer: "Answer the questions",
  endQuestions: "To the end of the questions",
  seeQuestions: "See the questions",

  refusedText: "This text was refused and is never used.",
  withdrawnText: "This text was withdrawn. Nobody gets it.",
  reasonWas: message<{ reason: string }>("The reason: “{{ reason }}”"),
  refusedFile: "The file cannot be used, for the reasons below.",
  problems: "What is wrong with the file",
  problemsMore: message<{ shown: string; all: string }>(
    "The first {{ shown }} of {{ all }} are shown.",
  ),
  problem: "What is wrong",
  line: "Line",
  ayah: "Ayah",
  whole: "Whole file",
  // What to do, by what went wrong. Never: repair the file.
  todo: "What to do",
  doPublisher:
    "Change nothing in the file. Send the publisher this list and ask for a corrected file, then import that one.",
  doVersion:
    "Import the file again and leave the version out, or write the one that the file says.",
  doVersionMissing:
    "Ask the publisher for the version, or look on the page the file came from. Then import the file again and write it there.",
  doSame: "Nothing: the same words are there already, in another text of this Edition.",
  doFindings:
    "So much is unclear that the file is probably of another kind than it seems. Compare it with a file that worked before, and ask the publisher.",
  doOurs:
    "This is a fault of our program and not of the file. Tell whoever runs the server, then import the same file again.",
  doAgain:
    "Our program has changed since this file was read. Import the same file again and answer its questions again.",
  doAnswer: "Import the same file again and answer otherwise where the list says so.",

  before: "Before it can be published",
  ready: "Nothing is missing. It can be published.",
  readyNoRight: "Nothing is missing. Somebody who may publish texts has to do it.",
  notReady: "It cannot be published yet. This is missing:",
  cannotTell: "What else is missing is told when “Publish” is pressed.",
  noSourceRight: "What the Source allows is shown only to staff who may see Sources.",
  publishedNote: "This text is published.",
  editionNotPublished:
    "This text is published, but its Edition is not. Listeners get neither until the Edition is published.",
  offeredNowhere: "The permission counts in no country, because each of them is blocked.",
  offeredUnknown: "Whether listeners get this text could not be read.",
  editionFailed: "The Edition could not be read, so what is missing cannot be told.",
  notOffered: "It is published, but listeners do not get it, for this reason:",

  compare: "Comparing with the publisher",
  compareLeft: message<{ open: string }>(
    "{{ open }} Surahs still have to be compared with the publisher’s own page or book.",
  ),
  compareLeftOne: "1 Surah still has to be compared with the publisher’s own page or book.",
  compareDone: "Every Surah was compared with the publisher’s own page or book.",
  compareWhy:
    "No program sees that a row was lost and all others moved up by one. A person sees it at once.",
  doCompare: "Compare the Surahs",
  seeCompare: "See the Surahs",

  changes: "Beside other versions",
  changesFrom: message<{ version: string }>("What changed since version {{ version }}"),
  changesNone: "There is no other text of this Edition to compare it with.",

  whatItIs: "What it is",
  translator: "Translator",
  isNewest: "It is the newest text of this Edition.",
  isNotNewest: "There is a newer text of this Edition.",
  newest: "Newest",
  passages: "Passages",
  size: "Size of the file",
  fingerprint: "Fingerprint of the file",
  fileSays: "What the file says of itself",
  fileSaysNothing: "Nothing",
  aboutId: message<{ value: string }>("Name: {{ value }}"),
  aboutTitle: message<{ value: string }>("Title: {{ value }}"),
  aboutLanguage: message<{ value: string }>("Language: {{ value }}"),
  aboutVersion: message<{ value: string }>("Version: {{ value }}"),
  aboutReleased: message<{ value: string }>("Released: {{ value }}"),
  aboutUrl: message<{ value: string }>("Address: {{ value }}"),
  imported: "Imported",
  importedBy: message<{ name: string }>("by {{ name }}"),
  decided: "Decided",
  counting: "Counting of the Ayahs",
  countingOther:
    "The publisher counts them in another way. All pages here show our numbers, so the publisher’s page can have another number for the same Ayah.",
  notSaid: "Not said",
  download: "Download the file",
  downloadFailed: "The file could not be fetched.",

  publish: "Publish",
  publishTitle: message<{ version: string }>("Publish version {{ version }}?"),
  publishText:
    "Listeners get this text as the word of the translator, as soon as its Edition is published too. A Surah that listeners get today keeps the version it has.",
  publishDone: "The text is published",
  publishMissing: "It was not published. This is missing:",
  withdraw: "Withdraw",
  withdrawTitle: message<{ version: string }>("Withdraw version {{ version }}?"),
  withdrawText:
    "Listeners cannot get this text any more, at once. The Edition stays published, but has nothing to show as long as none of its texts is. This one can be published again later.",
  withdrawDone: "The text was withdrawn",
  refuse: "Refuse",
  refuseTitle: message<{ version: string }>("Refuse version {{ version }}?"),
  refuseUnknown: "Refuse this text?",
  refuseText:
    "This text is never used and cannot be taken back: the answers and comparisons are lost with it. Listeners notice nothing. To try the same file again it has to be imported again.",
  refuseDone: "The text was refused",
  reasonHint: "What is wrong, and where. Staff read it in the history.",
  wrongState: "Somebody changed this text meanwhile. Look at it again.",
  notAsImported:
    "The text is not as it was imported, so it cannot be published. Tell whoever runs the server.",
};
