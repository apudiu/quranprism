import { message } from "@qp/ui";

/** What several pages of the catalog say in the same words. They load with the first of them. */
export const words = {
  // What a publisher can allow (SRC-4). Each is explained in one sentence, without law.
  uses: {
    text_display: "Show the text",
    recording: "Have the text read aloud",
    audio_hosting: "Offer its recordings from our servers",
    storage: "Keep copies of its recordings",
    audio_streaming: "Play its recordings from its own servers",
  },
  // In a table, where there is room for a word or two.
  usesShort: {
    text_display: "Text",
    recording: "Reading aloud",
    audio_hosting: "Recordings from us",
    storage: "Copies of recordings",
    audio_streaming: "Recordings from the publisher",
  },
  usesMean: {
    text_display: "Listeners can read the translation.",
    recording: "A person reads the translation aloud for us, and we record it.",
    audio_hosting:
      "Listeners hear the publisher’s recordings from us. That also needs “Keep copies of its recordings”.",
    storage: "The publisher’s recordings lie on our servers.",
    audio_streaming: "Listeners hear the recordings from the publisher. We keep no copy.",
  },
  sourceStates: {
    proposed: "Not decided yet",
    approved: "Approved",
    refused: "Refused",
    withdrawn: "Withdrawn",
    purging: "Being deleted",
    purged: "Deleted",
  },
  // Why nothing of a Source can be used, whatever its permissions say (SRC-1).
  nothing: {
    proposed: "Nothing of this Source may be used: nobody has approved it yet.",
    refused: "Nothing of this Source may be used: it was refused.",
    withdrawn: "Nothing of this Source may be used: it was withdrawn.",
    purging: "Nothing of this Source may be used: its texts and recordings are being deleted.",
    purged: "Nothing of this Source may be used: its texts and recordings were deleted for good.",
  },
  permissionStates: {
    in_force: "In force",
    not_yet: "Not yet in force",
    ended: "Ended",
    replaced: "Replaced",
    withdrawn: "Withdrawn",
    held: "No effect: the Source is not approved",
  },
  editionStates: {
    draft: "Draft",
    demo: "In the demo",
    published: "Published",
    disabled: "Disabled",
  },
  kinds: {
    institution: "Islamic institution or ministry",
    publisher: "Publisher",
    university_press: "University press",
  },
  // What a Source has to be before it is approved (SRC-2).
  criteria: {
    recognised_publisher:
      "It is an Islamic institution or ministry, an established publisher, or a university press.",
    named_translator: "Its works name their translator, their team or their reciter.",
    identifiable_edition: "For each work it is clear which edition it is.",
    traceable_origin: "It is known where its files come from.",
    no_copy: "It is the publisher itself, and nobody who copied from another one.",
  },
  // What deleting it for good does to each kind of entry (S66).
  tables: {
    permission_records: "Permissions",
    editions: "Editions",
    reciters: "Reciters",
    text_versions: "Texts",
    recordings: "Recordings",
  },
  otherTable: "Other entries",
  effects: {
    deleted: message<{ count: string }>("{{ count }}, deleted"),
    disabled: message<{ count: string }>("{{ count }}, disabled for good"),
    withdrawn: message<{ count: string }>("{{ count }}, withdrawn. Their documents stay"),
  },
  everywhere: "Everywhere",
  everywhereExcept: message<{ countries: string }>("Everywhere except {{ countries }}"),
  someCountries: message<{ count: string }>("{{ count }} countries"),
  noCountry: "Nowhere: blocked in each of its countries",
  wholeSource: "Everything of this Source",
  onlyReciters: "Named reciters only",
  someEditions: message<{ count: string }>("{{ count }} Editions"),
  oneEdition: "1 Edition",
  notAllowed: "Not allowed",
  noneInForce: "No permission is in force, so nothing may be used.",
  noneInForceEdition: "No permission in force covers this Edition, so nothing of it may be used.",
  seePermission: "See the permission",
  until: message<{ day: string }>("until {{ day }}"),
  openDays: message<{ day: string }>("From {{ day }}, without an end"),
  openDaysInText: message<{ day: string }>("from {{ day }}, without an end"),
  fromUntil: message<{ from: string; until: string }>("{{ from }} to {{ until }}"),
  noEnd: "without an end",
  onlyLatest: "Only while our text is the newest one",
  endsToday: "Ends today",
  endsTomorrow: "Ends tomorrow",
  endsIn: message<{ days: string }>("Ends in {{ days }} days"),
  utc: "Days are those of UTC. The last day counts until it is over.",
  notKnown: "Could not be read",

  blocks: "Blocked countries",
  blocksOfSource: "Nothing of this Source is offered there, whatever a permission says.",
  blocksOfEdition: "This Edition is not offered there, whatever a permission says.",
  blocksUnknown:
    "While a country is blocked, a listener whose country is not known gets nothing of it either.",
  noBlocks: "Blocked nowhere.",
  blocksOfItsSource: message<{ countries: string }>(
    "Its Source is blocked in {{ countries }}, and so is this Edition.",
  ),
  block: "Block a country",
  country: "Country",
  chooseCountry: "Choose a country",
  reason: "Reason",
  blockReasonHint: "Who asks for it, or which law. Only staff can read it.",
  blockAdded: message<{ country: string }>("Blocked in {{ country }}"),
  alreadyBlocked: "It is blocked there already.",
  blockedBy: message<{ name: string }>("by {{ name }}"),
  lift: "Lift",
  liftOf: message<{ country: string }>("Lift the block in {{ country }}"),
  liftTitle: message<{ country: string }>("Lift the block in {{ country }}?"),
  liftText:
    "What the permissions allow there is offered again within minutes. Do this only when the reason is gone.",
  liftReason: message<{ reason: string }>("It was blocked for this reason: “{{ reason }}”"),
  lifted: message<{ country: string }>("No longer blocked in {{ country }}"),
  liftedAlready: "Somebody lifted it already.",
  blocksReadOnly: "You can see this, and not change it.",
  cancel: "Cancel",

  download: "Download the document",
  downloadFailed: "The document could not be fetched.",

  sourceDeleted:
    "The deletion of this Source was asked for, which is final. Nothing can be added to it or changed.",
  editions: "Editions",
  noEditionsOfSource: "There is no Edition of this Source yet.",
  noEditionsOfTranslator: "There is no Edition of this Translator yet.",
  newEdition: "New Edition",
  title: "Title",
  translator: "Translator",
  source: "Source",
  year: "Year",
  state: "State",
  language: "Language",

  // What an Edition or its text cannot be published without, by what the API names (SRC-1, SRC-4).
  missing: {
    source: "Its Source is not approved.",
    permission: "No permission in force allows its text to be shown.",
    newest:
      "The permission for its text counts only for the newest text of the Edition, and there is a newer one with other words or notes.",
    translator: "Its Translator is disabled.",
    purge:
      "Its Source is being deleted, or was. That is final: this Edition can never be published.",
    text: "None of its texts is published. The text comes first, the Edition after it.",
    disabled: "Its Edition is disabled.",
    numbering: "Its Edition counts the Ayahs in another way than this text was imported with.",
    comparison: "Not every Surah was compared with the publisher’s own page or book.",
  },
  // A permission that counts only for the newest text (S15).
  newest: {
    unknown:
      "The permission counts only for the newest text of the Edition. Whether this one still has the words and notes of the newest could not be found out.",
    partly:
      "One of its permissions counts only for the newest text of the Edition, and there is a newer one with other words or notes. Where no other permission counts, listeners do not get this text.",
    edition:
      "The permission counts only for the newest text of the Edition, and what is published has other words or notes. Listeners do not get it.",
    editionUnknown:
      "The permission counts only for the newest text of the Edition. Whether what is published still has the words and notes of the newest could not be found out.",
  },
  goSource: "To the Source",
  goPermission: "Add a permission",
  goPermissions: "To the permissions of the Source",
  goTranslator: "To the Translator",
  goEdition: "To the Edition",
  goText: "To the text",
  goImport: "Import a text",
  goCompare: "Compare the Surahs",

  // The words of a translation, as they came in one file of its publisher (TRA-10).
  texts: {
    title: "Texts",
    states: {
      importing: "Being read",
      checking: "Questions open",
      building: "Being made",
      draft: "Draft",
      published: "Published",
      withdrawn: "Withdrawn",
      refused: "Refused",
    },
    working: {
      importing: "The program is reading the file",
      building: "The program is making the text",
    },
    openOne: "1 question to answer",
    openMany: message<{ count: string }>("{{ count }} questions to answer"),
    toEnd: "The questions have to be ended",
    compareOne: "1 Surah to compare",
    compareMany: message<{ count: string }>("{{ count }} Surahs to compare"),
    toPublish: "Can be published",
    version: message<{ version: string }>("Version {{ version }}"),
    noVersion: "Version not known yet",
    versionLabel: "Version",
    released: "Released",
    retrieved: "Fetched",
    waits: "Waits for",
    newest: "The newest",
    nothingYet: "There is no text of this Edition yet. It comes from a file of its publisher.",
    import: "Import a text",
    // What is asked about a file, by the kind that the API gives it. The history names it too.
    questions: {
      identity: "Is this the right text?",
      version: "Another text has this version",
      language: "Is this the right language?",
      round_brackets: "Words in round brackets",
      joined: "The same text for several Ayahs",
      reading: "Numbers, signs and brackets",
      markup: "Signs of a web page",
      characters: "Characters that nobody sees or expects",
      copy: "The words of another Ayah",
      shifted: "Texts at the wrong Ayahs",
      script: "No letters, or another script",
      length: "Far too short or too long",
    },
    answers: {
      accept: "It is right as it stands",
      added: "The translator’s own additions",
      text: "Part of the translation",
      joined: "One text for these Ayahs together",
      separate: "The same words for each Ayah",
      read: "Every place was named",
    },
    // One place in a text, in a word or two.
    places: {
      text: "Words of the translation",
      added: "Added words",
      note: "Sign of a note",
      label: "Printed number",
      as_it_is: "As it stands",
    },
    verdicts: { same: "The same", not_same: "Not the same" },
  },

  slugTaken: "This short name is in use already. It stays in use for good.",
  history: "History",
};
