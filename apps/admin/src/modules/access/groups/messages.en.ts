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
  add: "New group",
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
  membersText: "The groups of somebody are on their own page, and are changed there.",
  toUsers: "Go to the users",

  remove: "Delete group",
  removeTitle: message<{ name: string }>("Delete “{{ name }}”?"),
  removeText:
    "Whoever is in it can no longer do what only this group allows. This cannot be undone.",
  removed: "Group deleted",
};
