import { message } from "@qp/ui";

export const words = {
  title: "Compare with the publisher",
  one: "Compare a Surah",
  toText: "Back to the text",
  toList: "All Surahs",
  notYet: "There is no text to compare yet. Its questions come first.",
  intro:
    "No program sees that a row was lost and all others moved up by one, or that two neighbours changed places. So a person lays each Surah beside the publisher’s own page or book. You can stop after any Surah and go on another day.",
  noRight: "You can see what was compared, and not compare.",
  over: "This text cannot be compared now.",
  done: message<{ done: string; all: string }>("{{ done }} of {{ all }} are compared"),
  next: "Compare the next Surah",
  allDone: "Every Surah is compared",

  surah: "Surah",
  ayahs: "Ayahs",
  ayahsInPassages: message<{ ayahs: string; passages: string }>(
    "{{ ayahs }} in {{ passages }} passages",
  ),
  length: "Letters",
  expected: "Usual",
  state: "State",
  open: "To compare",
  standsOut: "Length stands out",
  same: "The same",
  notSame: "Not the same",
  sameAs: "The same words were compared in an earlier version",
  find: "Find a Surah",
  show: "Show",
  hide: "Hide",
  every: "Every Surah",
  onlyOpen: "To compare",
  onlyOdd: "Length stands out",
  none: "There is no Surah.",

  heading: message<{ number: string; name: string }>("{{ number }} {{ name }}"),
  counts: message<{ letters: string; expected: string }>(
    "{{ letters }} letters. From the length of the Arabic, about {{ expected }} would be usual.",
  ),
  standsOutLong:
    "That is clearly another length than usual. Look closely whether something is missing.",
  how: "Open the publisher’s page or book at this Surah. Compare each of these Ayahs with it, letter by letter. The first, the last and some by chance show whether rows have moved.",
  oddAyah: "Its length stands out",
  looked: message<{ ayah: string }>("I have compared {{ ayah }} with the publisher"),
  notes: "Notes",
  lost: "This Ayah is in no passage of the text.",
  whole: "The whole Surah",
  mapping:
    "The publisher counts the Ayahs in another way than we do. The numbers here are ours: go by the words and not by the numbers.",

  with: "Compared with",
  withHint:
    "The book and its page, or the address of the page. Whoever doubts it later looks there.",
  takeLast: message<{ last: string }>("Write the same as you did last: {{ last }}"),
  verdict: "Is it the same?",
  yes: "Yes, the same words at the same Ayahs",
  yesHint: "This Surah is done. When all are, the text can be published.",
  no: "No, something is different",
  noHint: "That ends this text for good: it is refused, also if only one letter is different.",
  save: "Save",
  endTitle: "Refuse this text for good?",
  endText:
    "You say that this Surah is not the same as at the publisher’s. The text is refused at once, nobody can take that back, and what was compared so far is lost with it. The publisher has to be asked for a right file.",
  end: "Refuse the text",
  ended: "The text was refused",
  meanwhile:
    "Somebody else compared this Surah while you were at it. Their result stands above. Nothing of yours was saved.",
  rightGone:
    "You may not compare any more, so this cannot be saved. What you wrote stays here until you leave the page.",
  overMeanwhile:
    "This text cannot be compared any more, so this cannot be saved. What you wrote stays here until you leave the page.",
  readBeforeFailed: "The Surah could not be read again before saving, so nothing was saved.",
  wrongState: "Somebody changed this text meanwhile. Look at it again.",
  again: "Compare it again",
  was: message<{ verdict: string }>("Result: {{ verdict }}"),
  wasWith: message<{ what: string }>("Compared with: {{ what }}"),
  by: message<{ name: string }>("by {{ name }}"),
  previous: "Previous Surah",
  following: "Next Surah",
};
