import { message } from "@qp/ui";

/** The words of the pages about Editions. */
export const words = {
  edition: "Edition",
  back: "Editions",
  find: "Find Editions",
  search: "Title, Translator or short name",
  anyLanguage: "All languages",
  anyState: "All states",
  empty:
    "There are no Editions yet. An Edition is one translation as one publisher brought it out.",
  add: "New Edition",

  source: "Source",
  sourceHint:
    "Who published it. It can never be changed: from another publisher it is another Edition.",
  translator: "Translator",
  translatorHint: "It can never be changed.",
  title: "Title",
  titleHint: "As it stands on the book, in its own language.",
  slug: "Short name",
  slugHint:
    "For addresses that people share, such as example-press-2015. Small letters, digits and hyphens. It can never be changed.",
  slugWrong: "Only small letters, digits, and single hyphens between them.",
  language: "Language",
  state: "State",
  year: "Year",
  yearHint: "Four digits, if it is known.",
  yearWrong: "Enter a year with four digits, or nothing.",
  editionName: "Which edition",
  editionNameHint: "Such as “2nd edition”.",
  isbn: "ISBN",
  isbnWrong: "This is no ISBN: a digit is wrong or missing.",
  reviser: "Revised by",
  numbering: "How the Ayahs are counted",
  numberingStandard: "As we count them: 6,236 Ayahs",
  numberingOther: "In another way",
  numberingOtherHint: "Its text can be used only after both ways were matched.",
  none: "Not given",

  whatItIs: "What it is",
  create: "Add as a draft",
  created: "Edition added as a draft",
  edit: "Edit",
  save: "Save",
  saved: "Saved",
  cancel: "Cancel",

  allowed: "What is allowed today",
  noSourceRight:
    "What its Source allows is not shown to you. Ask whoever manages the groups, if you need it.",

  // What is missing before listeners can get it (SRC-1, SRC-4).
  before: "Before it can be published",
  ready: "Nothing is missing. It can be published.",
  readyNoRight: "Nothing is missing. Somebody who may publish Editions can publish it now.",
  notReady: "It cannot be published yet. This is missing:",
  cannotTell: "What is missing is told when “Publish” is pressed.",
  missing: {
    source: "Its Source is not approved.",
    permission: "No permission in force allows its text to be shown.",
    translator: "Its Translator is disabled.",
    purge:
      "Its Source is being deleted, or was. That is final: this Edition can never be published.",
  },
  goSource: "To the Source",
  goPermission: "Add a permission",
  goPermissions: "To the permissions of the Source",
  goTranslator: "To the Translator",

  notOffered: "It is published, but listeners do not get it, for this reason:",
  offeredNowhere: "The permission counts in no country, because each of them is blocked.",

  publish: "Publish",
  publishTitle: message<{ title: string }>("Publish “{{ title }}”?"),
  publishText: message<{ where: string }>(
    "Listeners get it from now on, as long as a permission allows it. At present that is: {{ where }}.",
  ),
  publishTextUnknown:
    "Listeners get it from now on, wherever a permission allows it, and as long as it does.",
  publishDone: "Edition published",
  publishMissing: "It was not published, because something is missing by now:",

  demo: "Show in the demo",
  demoTitle: message<{ title: string }>("Show “{{ title }}” in the demo?"),
  demoText:
    "Only somebody with a link to the demo sees it, and never the public. Use it only if the publisher’s own terms allow that much.",
  demoDone: "Edition is in the demo",

  disable: "Disable",
  disableTitle: message<{ title: string }>("Disable “{{ title }}”?"),
  disableText:
    "Listeners do not get it any more, from now on. When you enable it later it comes back as a draft, and has to be published again.",
  disableDone: "Edition disabled",
  disabledNote:
    "It is disabled. When it is enabled it comes back as a draft, and nobody gets it before it is published again.",

  enable: "Enable as a draft",
  enableTitle: message<{ title: string }>("Enable “{{ title }}” as a draft?"),
  enableText:
    "It comes back as a draft, also if it was published before. Listeners get it only when it is published again.",
  enableDone: "Edition is a draft again",

  wrongState: "Somebody has changed its state meanwhile. Look at it again.",
};
