/** The words of the audit log. They load with it. */
export const words = {
  action: "Change",
  who: "By",
  when: "When",
  subject: "Concerns",
  details: "Details",
  empty: "Nothing was changed yet.",
  find: "Filter the log",
  anyAction: "All changes",
  actor: "By",
  oneUser: "One user",
  oneGroup: "One group",

  // By the name the API writes (ADM-12). One that is not here is shown as it is.
  actions: {
    "group.create": "Group created",
    "group.update": "Group changed",
    "group.delete": "Group deleted",
    "group_permission.add": "Permission given",
    "group_permission.remove": "Permission taken away",
    "group_membership.add": "Added to a group",
    "group_membership.remove": "Removed from a group",
    "admin.grant": "Admin rights given at the server",
    "user.disable": "Account disabled",
    "user.enable": "Account enabled",
  },
  // By the keys of what was changed.
  keys: {
    name: "Name",
    description: "Description",
    permission: "Permission",
    permissions: "Permissions",
    group: "Group",
    group_id: "Group",
  },
  cli: "Command line of the server",
  system: "The system",
  gone: "Somebody whose account is deleted",
  user: "The user",
  group: "The group",
  nothing: "Empty",
};
