import { message } from "@qp/ui";

/** The words of the page about languages. */
export const words = {
  nameEnglish: "Name in English",
  nameNative: "Name it has itself",
  nameNativeHint: "As its speakers write it, such as বাংলা for Bangla. Listeners see this one.",
  tag: "Language code",
  tagHint: "As everybody writes it, such as en, bn or zh-Hans. It can never be changed.",
  direction: "Direction",
  ltr: "From left to right",
  rtl: "From right to left",
  state: "State",
  active: "Active",
  disabled: "Disabled",

  find: "Find languages",
  search: "Name or code",
  anyState: "Active and disabled",
  empty: "There are no languages yet.",
  arabicFixed: "Arabic is always there, and cannot be disabled.",

  add: "New language",
  create: "Add language",
  created: "Language added",
  edit: "Edit",
  save: "Save",
  saved: "Saved",
  cancel: "Cancel",
  exists: "There is a language with this code already.",
  tagWrong: "This is not the usual code of a language. Examples: en, bn, zh-Hans.",
  arabicDirection: "Arabic always runs from right to left.",

  disable: "Disable",
  disableTitle: message<{ name: string }>("Disable {{ name }}?"),
  disableText:
    "Listeners can no longer choose it, and no Translator can be added for it. Playlists that have it already go on.",
  disableDone: "Language disabled",
  enable: "Enable",
  enableTitle: message<{ name: string }>("Enable {{ name }}?"),
  enableText: "Listeners can choose it again, as far as there is something published in it.",
  enableDone: "Language enabled",
};
