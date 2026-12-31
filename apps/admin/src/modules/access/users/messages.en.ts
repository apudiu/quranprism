import { message } from "@qp/ui";

/** The words of the pages about users. They load with the first of them. */
export const words = {
  user: "User",
  name: "Name",
  email: "Email address",
  joined: "Joined",
  state: "Status",
  active: "Active",
  disabled: "Disabled",
  unconfirmed: "Address not confirmed",
  find: "Find users",
  empty: "Nobody has an account yet.",
  back: "Users",
  history: "History",
  done: "What they changed",

  groups: "Groups",
  noGroups: "In no group. An account without one is a listener.",
  addToGroup: "Add to a group",
  group: "Group",
  chooseGroup: "Choose a group",
  inAll: "This person is in every group there is.",
  add: "Add",
  cancel: "Cancel",
  added: message<{ group: string }>("Added to {{ group }}"),

  takeOut: "Remove",
  takeOutOf: message<{ group: string }>("Remove from {{ group }}"),
  takeOutTitle: message<{ name: string; group: string }>("Remove {{ name }} from “{{ group }}”?"),
  takeOutText: "They can no longer do what only this group allows, from now on.",
  takeOutSelf: "This is your own account. You can no longer do what only this group allows.",
  takenOut: message<{ group: string }>("Removed from {{ group }}"),
  notInIt: "They are not in this group any more.",

  disable: "Disable account",
  disableTitle: message<{ name: string }>("Disable the account of {{ name }}?"),
  disableText:
    "They are signed out everywhere and cannot sign in. Nothing of theirs is deleted, and you can enable the account again.",
  disableDone: "Account disabled",
  enable: "Enable account",
  enableTitle: message<{ name: string }>("Enable the account of {{ name }}?"),
  enableText: "They can sign in again, with the groups they are in.",
  enableDone: "Account enabled",
};
