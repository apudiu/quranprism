import { message } from "@qp/ui";

/** The words of the pages about groups. They load with the first of them. */
export const words = {
  group: "Group",
  name: "Name",
  description: "Description",
  descriptionHint: "What the people in it do.",
  none: "None",
  createdOn: "Created on",
  empty: "There are no groups yet. A group says what the people in it may do.",
  newGroup: "New group",
  edit: "Edit",
  history: "History",
  create: "Create group",
  created: "Group created",
  save: "Save",
  cancel: "Cancel",
  nameTaken: "There is a group with this name already.",
  back: "Groups",

  allows: "What it allows",
  allowsNothing: "This group allows nothing yet.",
  noCatalog: "You can see what it allows, and not change it.",
  notSaved: "This was not changed.",
  linkGone: "It was taken away already.",

  members: "Who is in it",
  noMembers: "Nobody is in it yet.",
  email: "Email address",
  addMember: "Add somebody",
  memberHint: "They need an account already.",
  add: "Add",
  added: message<{ name: string }>("{{ name }} added"),
  takeOut: "Remove from the group",
  takeOutTitle: message<{ name: string; group: string }>("Remove {{ name }} from “{{ group }}”?"),
  takeOutText: "They can no longer do what only this group allows, from now on.",
  takeOutSelf: "This is your own account. You can no longer do what only this group allows.",
  takenOut: message<{ name: string }>("{{ name }} removed"),
  notInIt: "They are not in this group any more.",

  remove: "Delete group",
  removeTitle: message<{ name: string }>("Delete “{{ name }}”?"),
  removeText:
    "Whoever is in it can no longer do what only this group allows. This cannot be undone.",
  removed: "Group deleted",
};
