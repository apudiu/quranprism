import { message } from "@qp/ui";

export const words = {
  title: "What changed",
  toText: "Back to the text",
  heading: message<{ after: string; before: string }>("Version {{ after }} beside {{ before }}"),
  noBefore: "Choose on the page of the text what to compare it with.",
  notMade: "One of the two texts is not made yet, so they cannot be compared.",
  intro:
    "What the publisher changed, passage by passage. Struck through is what only the older text has, underlined what only the newer one has.",
  nothing: "Nothing is different: every word, bracket and note is the same.",
  totals: "In all Surahs",
  surah: "Surah",
  name: message<{ number: string; name: string }>("{{ number }} {{ name }}"),
  // Each passage counts once, by what matters most in it.
  spoken: "Read words",
  text: "Only the text",
  notes: "Only notes",
  kinds: {
    spoken: "Words that are read aloud have changed",
    text: "The text has changed, but no word that is read aloud",
    notes: "Only notes have changed",
  },
  kind: "What changed",
  anyKind: "Everything",
  anySurah: "Every Surah",
  find: "Find a change",
  perSurah: "By Surah",
  passages: "Passage by passage",
  none: "There is no such change.",
  joined: message<{ before: string; after: string }>(
    "The Ayahs are divided in another way: before {{ before }}, now {{ after }}.",
  ),
  withAdded: "A narrator who reads the added words aloud reads something else now.",
  withoutAdded: "A narrator who leaves the added words out reads something else now.",
  onlyBefore: "Only in the older text:",
  onlyAfter: "Only in the newer text:",
  sameLooks:
    "Some words stand here twice and look the same. Their letters are the same, but stored in another way: whoever reads them sees no difference.",
  notesTitle: "Notes",
  failed: "The changes could not be read.",
  more: "Show more",
};
