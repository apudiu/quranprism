/**
 * Every word the shared parts say themselves. An app gives them once, from its
 * dictionary, to UiProvider; no text lives in this package, which speaks
 * whatever language the app does.
 */
export interface UiText {
  /** The cross of a dialog, a sheet and a message. */
  close: string;
  cancel: string;
  /** The button and the menu that hold what did not fit. */
  more: string;
  tryAgain: string;
  /** Read out where a button only shows that it is working. */
  working: string;
  /** Under content that is still loading after 8 seconds. */
  slow: string;
  /** Before the reason why something did not load. */
  loadFailed: string;
  /** The same, when what was loaded before is still on the page. */
  refreshFailed: string;
  /** A part of the page did not come, such as a menu: after a release, or without a connection. */
  partFailed: string;
  reload: string;
  /** The name of the place where short messages appear. */
  notices: string;

  /** The choice of light or dark, and its three answers. "system" is what the device is set to. */
  theme: string;
  themes: Record<"system" | "light" | "dark", string>;

  show: string;
  hide: string;

  /** Under a required field left empty, and under one the browser finds wrong. */
  required: string;
  /** The same for a box that has to be ticked, and for a list or a group of choices. */
  requiredTick: string;
  requiredChoice: string;
  invalid: string;
  invalidEmail: string;
  /** Above a form with several mistakes. */
  problems: (count: number) => string;

  /** A value of the record that is not offered any more, when its name is not known. */
  noLongerOffered: string;

  unsaved: string;
  /** Instead, in a form that waits for a save from before it was opened. */
  stillSaving: string;
  /** The same, while the record is read again; and when that failed, with a button. */
  readingAgain: string;
  notReadAgain: string;
  /** In a box that asks about something, when that has left the page meanwhile. */
  gone: string;
  /**
   * Under a field that was changed here and in the record: "This is now 45,000.
   * Your entry is kept, …", and the plain sentence where the value is not shown.
   */
  changedTo: (value: string) => string;
  changedMeanwhile: string;
  /** In that sentence: for no value, and around free text. */
  nothing: string;
  quoted: (text: string) => string;
  /** The buttons beside it. */
  useThis: string;
  showAll: string;
  showLess: string;
  /** Above the form, when it is two or more. */
  fieldsChanged: (count: number) => string;
  /** In place of it, once that is so. */
  saved: string;
  discarded: string;
  save: string;
  discard: string;
  /** The question on the way out of a form, and its two answers. */
  leaveTitle: string;
  leaveText: string;
  /** The same while a save is running. */
  leaveSavingTitle: string;
  leaveSavingText: string;
  /** Instead, where nobody can leave before the answer: only "Stay" stands under it. */
  savingTitle: string;
  savingText: string;
  leave: string;
  stay: string;

  /** For what cannot be undone: "Type December 2026 to confirm." */
  typeToConfirm: (value: string) => string;
  typedWrong: string;
}
