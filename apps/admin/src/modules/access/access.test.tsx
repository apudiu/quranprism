// Groups, users and the audit log against a stand-in API that keeps what is changed.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  at,
  buttons,
  closeApp,
  comeBack,
  dialogShows,
  field,
  fill,
  find,
  main,
  menu,
  nameOf,
  noDialog,
  openApp,
  pick,
  press,
  rows,
  saidUnder,
  settle,
  shows,
  text,
} from "~/lib/testing-app";
import { fakeBrowser, id, listOf, signedInAs, until, type FakeAPI } from "~/lib/testing";

const EDITORS = id(1);
const SUPPORT = id(2);
const CY = id(11);
const ALL = [
  "group:view",
  "group:create",
  "group:update",
  "group:delete",
  "permission:view",
  "user:view",
  "user:disable",
  "audit_log:view",
];
const WHEN = "2026-12-31T04:44:14Z";

let api: FakeAPI;
let sent: { route: string; body: unknown }[];
let groups: { id: string; name: string; description: string | null; permissions: string[] }[];
let cy: { id: string; name: string; email: string; groups: string[]; is_disabled: boolean };

const dated = <T extends object>(one: T) => ({ ...one, created_at: WHEN, updated_at: WHEN });
const catalog = ["audit_log:view", "group:update", "group:view", "user:view"].map((name, i) => ({
  id: id(100 + i),
  name,
  subject: name.split(":")[0]!,
  action: name.split(":")[1]!,
  description: `May ${name}`,
}));
const empty = (): Response => new Response(null, { status: 204 });

/** Answers a write, and keeps what was sent. */
function takes(route: string, then: (body: never) => Response): void {
  api.routes[route] = async (req) => {
    const typed = await req.text();
    const body: unknown = typed ? JSON.parse(typed) : undefined;
    sent.push({ route, body });
    return then(body as never);
  };
}

beforeEach(() => {
  api = fakeBrowser();
  api.permissions.ann = ALL;
  signedInAs("ann");
  sent = [];
  groups = [
    { id: EDITORS, name: "Editors", description: "Add recordings", permissions: ["group:view"] },
    { id: SUPPORT, name: "Support", description: null, permissions: [] },
  ];
  cy = { id: CY, name: "Cy", email: "cy@example.com", groups: ["Editors"], is_disabled: false };
  const { routes } = api;
  // The lists leave out what a group allows and what somebody is in, as the API does.
  routes["GET /v1/admin/groups"] = () =>
    listOf(groups.map((group) => ({ ...dated(group), permissions: undefined })));
  routes["GET /v1/admin/permissions"] = () => listOf(catalog);
  for (const group of [EDITORS, SUPPORT]) {
    routes[`GET /v1/admin/groups/${group}`] = () => {
      const found = groups.find((g) => g.id === group);
      return found ? Response.json(dated(found)) : Response.json({}, { status: 404 });
    };
  }
  const user = () => ({ ...dated(cy), email_verified: true });
  routes["GET /v1/admin/users"] = (req) => {
    const asked = new URL(req.url).searchParams;
    const email = asked.get("email") ?? "";
    const inGroup = asked.get("group_id");
    const isIn = (group: string | null): boolean =>
      group === null || cy.groups.includes(groups.find((g) => g.id === group)?.name ?? "");
    if (!isIn(inGroup)) return listOf([]);
    return listOf(cy.email.includes(email) ? [{ ...user(), groups: undefined }] : []);
  };
  routes[`GET /v1/admin/users/${CY}`] = () => Response.json(user());
  // Whoever is signed in has a page as well.
  routes["GET /v1/admin/users/ann"] = () =>
    Response.json({ ...user(), id: "ann", name: "Ann", email: "ann@example.com" });
});
afterEach(closeApp);

const switchOf = (name: string): HTMLElement | undefined =>
  [...main().querySelectorAll<HTMLElement>("[role=switch]")].find(
    (s) =>
      document.querySelector(`label[for="${s.id}"]`)?.textContent?.includes(name) ||
      s.closest("li")?.textContent?.includes(name),
  );
const isOn = (name: string): boolean => {
  const found = switchOf(name)!;
  return found.getAttribute("aria-checked") === "true" || (found as HTMLInputElement).checked;
};

describe("who sees what (ADM-15, ACL-5)", () => {
  it.each([
    ["/groups", "group:view", "GET /v1/admin/groups"],
    [`/groups/${EDITORS}`, "group:view", `GET /v1/admin/groups/${EDITORS}`],
    ["/users", "user:view", "GET /v1/admin/users"],
    [`/users/${CY}`, "user:view", `GET /v1/admin/users/${CY}`],
    ["/audit-log", "audit_log:view", "GET /v1/admin/audit-log"],
  ])("does not open %s without %s", async (path, permission, route) => {
    api.permissions.ann = ALL.filter((one) => one !== permission);
    openApp(path);
    await shows("No access");
    expect(api.times(route)).toBe(0);
  });

  it("offers in the navigation what the permissions say, and nothing else", async () => {
    api.permissions.ann = ["user:view", "audit_log:view"];
    openApp("/users");
    await shows("cy@example.com");
    const names = [...document.querySelectorAll("nav a")].map((a) => a.textContent?.trim());
    expect(names).toContain("Users");
    expect(names).toContain("Audit log");
    expect(names).not.toContain("Groups");
  });

  it("offers nobody a change they may not make", async () => {
    api.permissions.ann = ["group:view", "user:view"];
    openApp(`/groups/${EDITORS}`);
    await shows("You can see what it allows, and not change it.");
    expect(main().textContent).toContain("group:view");
    expect(main().querySelector("[role=switch]")).toBeNull();
    expect(buttons(main())).not.toContain("Edit");
    expect(api.times("GET /v1/admin/permissions")).toBe(0);
  });

  it("offers nobody a change of a person that they may not make", async () => {
    api.permissions.ann = ["group:view", "user:view"];
    openApp(`/users/${CY}`);
    await shows("Editors");
    for (const name of ["Add to a group", "Remove from Editors", "Disable account", "More"]) {
      expect(buttons(main())).not.toContain(name);
    }
  });

  it("tells staff whose address is not confirmed why nothing is here (ACC-2)", async () => {
    api.unconfirmed.add("ann");
    openApp("/groups");
    await shows("Confirm your email address first.");
    expect(api.times("GET /v1/admin/groups")).toBe(0);
  });
});

describe("groups", () => {
  it("creates one, and goes on to what it allows (ACL-3)", async () => {
    takes("POST /v1/admin/groups", (body: { name: string; description: string }) => {
      groups.push({ id: SUPPORT, permissions: [], ...body });
      return Response.json(dated(groups.at(-1)!), { status: 201 });
    });
    groups.pop();
    openApp("/groups");
    await shows("Add recordings");
    await press("New group");
    await dialogShows("New group");
    await press("Create group");
    expect(sent).toEqual([]);
    await fill("Name", "  Support ");
    await press("Create group");
    await at(`/groups/${SUPPORT}`);
    expect(sent[0]!.body).toEqual({ name: "Support", description: "" });
    await shows("May audit_log:view");
  });

  it("says at the name that it is taken", async () => {
    api.fail("POST /v1/admin/groups", 409, { code: "group_name_taken" });
    openApp("/groups");
    await shows("Add recordings");
    await press("New group");
    await dialogShows("New group");
    await fill("Name", "Editors");
    await press("Create group");
    await saidUnder("Name", "There is a group with this name already.");
    expect((await field("Name")).value).toBe("Editors");
  });

  it("changes the name, and can take the description away", async () => {
    takes(`PATCH /v1/admin/groups/${EDITORS}`, (body: object) => {
      Object.assign(groups[0]!, body);
      return Response.json(dated(groups[0]!));
    });
    openApp(`/groups/${EDITORS}`);
    await shows("Add recordings");
    await press("Edit");
    await dialogShows("Edit");
    await fill("Name", "Recorders");
    await fill("Description", "");
    await press("Save");
    await noDialog();
    expect(sent[0]!.body).toEqual({ name: "Recorders", description: "" });
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Recorders"));
    expect(main().textContent).not.toContain("Add recordings");
  });

  it("sends only what was changed, so that a colleague's change stays", async () => {
    takes(`PATCH /v1/admin/groups/${EDITORS}`, (body: object) => {
      Object.assign(groups[0]!, body);
      return Response.json(dated(groups[0]!));
    });
    openApp(`/groups/${EDITORS}`);
    await shows("Add recordings");
    await press("Edit");
    await dialogShows("Edit");
    // Nobody here has read it again.
    groups[0]!.name = "Recorders";
    await fill("Description", "Something else");
    await press("Save");
    await noDialog();
    expect(sent[0]!.body).toEqual({ description: "Something else" });
    expect(groups[0]!.name).toBe("Recorders");
    // Nothing changed is nothing to send.
    await until(() => expect(main().querySelector("h1")?.textContent).toBe("Recorders"));
    await press("Edit");
    await dialogShows("Edit");
    await press("Save");
    await noDialog();
    expect(sent).toHaveLength(1);
  });

  it("asks for the permission to change one, and not for that to create one", async () => {
    api.permissions.ann = ["group:view", "group:update"];
    takes(`PATCH /v1/admin/groups/${EDITORS}`, () => Response.json(dated(groups[0]!)));
    openApp(`/groups/${EDITORS}`);
    await shows("Add recordings");
    await press("Edit");
    await dialogShows("Edit");
    await fill("Name", "Recorders");
    await press("Save");
    await noDialog();
    expect(sent).toHaveLength(1);
  });

  it("creates one without the permission to change others", async () => {
    api.permissions.ann = ["group:view", "group:create"];
    takes("POST /v1/admin/groups", () => Response.json(dated(groups[1]!), { status: 201 }));
    openApp("/groups");
    await shows("Add recordings");
    await press("New group");
    await dialogShows("New group");
    await fill("Name", "Support");
    await press("Create group");
    await until(() => expect(sent).toHaveLength(1));
  });

  it("says that a change was refused, also when the switches go with the permission", async () => {
    openApp(`/groups/${EDITORS}`);
    await shows("May audit_log:view");
    api.permissions.ann = ["group:view"];
    api.fail(`POST /v1/admin/groups/${EDITORS}/permissions`, 403, {
      code: "insufficient_permissions",
    });
    switchOf("May audit_log:view")!.click();
    await shows("You can see what it allows, and not change it.");
    expect(text()).toContain("This was not changed. You do not have permission.");
    expect(main().querySelector("[role=switch]")).toBeNull();
  });

  it("gives and takes a permission at once (ACL-7)", async () => {
    const [audit, , view] = catalog;
    takes(`POST /v1/admin/groups/${EDITORS}/permissions`, (body: { permission_id: string }) => {
      groups[0]!.permissions.push(catalog.find((p) => p.id === body.permission_id)!.name);
      return empty();
    });
    takes(`DELETE /v1/admin/groups/${EDITORS}/permissions/${view!.id}`, () => {
      groups[0]!.permissions = groups[0]!.permissions.filter((name) => name !== view!.name);
      return empty();
    });
    openApp(`/groups/${EDITORS}`);
    await shows("May audit_log:view");
    expect(isOn("May audit_log:view")).toBe(false);
    expect(isOn("May group:view")).toBe(true);
    // One after the other without waiting: both are meant.
    switchOf("May audit_log:view")!.click();
    switchOf("May group:view")!.click();
    await until(() => {
      expect(isOn("May audit_log:view")).toBe(true);
      expect(isOn("May group:view")).toBe(false);
    });
    await until(() => expect(sent).toHaveLength(2));
    expect(sent.find((s) => s.route.startsWith("POST"))!.body).toEqual({
      permission_id: audit!.id,
    });
    expect(groups[0]!.permissions).toEqual(["audit_log:view"]);
  });

  it("turns the switch back, and says why, when nobody could manage the groups (ACL-9)", async () => {
    groups[0]!.permissions = ["group:update"];
    api.fail(`DELETE /v1/admin/groups/${EDITORS}/permissions/${catalog[1]!.id}`, 409, {
      code: "last_admin_protected",
    });
    openApp(`/groups/${EDITORS}`);
    await shows("May group:update");
    switchOf("May group:update")!.click();
    await shows("Nobody could manage the groups after this.");
    await until(() => expect(isOn("May group:update")).toBe(true));
    // Refused may also mean that somebody else was quicker: the group is read again.
    await until(() => expect(api.times(`GET /v1/admin/groups/${EDITORS}`)).toBe(2));
  });

  it("asks before it deletes one, and goes back to the list", async () => {
    takes(`DELETE /v1/admin/groups/${EDITORS}`, () => {
      groups.shift();
      return empty();
    });
    openApp(`/groups/${EDITORS}`);
    await shows("Add recordings");
    expect(await menu("More")).toEqual(["History", "Delete group"]);
    await press("Delete group");
    await dialogShows("Delete “Editors”?");
    expect(sent).toEqual([]);
    await press("Delete group");
    await at("/groups");
    await shows("Group deleted");
    await until(() => expect(rows().join()).toContain("Support"));
    expect(rows().join()).not.toContain("Editors");
    expect(sent).toHaveLength(1);
  });
});

describe("a question about what has changed meanwhile", () => {
  const isStopped = async (): Promise<void> => {
    await comeBack();
    await dialogShows("This has changed since you opened it.");
    expect(sent).toEqual([]);
  };

  it("does not delete a group that is another one by now", async () => {
    takes(`DELETE /v1/admin/groups/${EDITORS}`, empty);
    openApp(`/groups/${EDITORS}`);
    await shows("Add recordings");
    await menu("More");
    await press("Delete group");
    await dialogShows("Delete “Editors”?");
    groups[0]!.description = "Everything about recordings";
    await isStopped();
  });

  it("does not disable an account that is another one by now", async () => {
    takes(`POST /v1/admin/users/${CY}/disable`, empty);
    openApp(`/users/${CY}`);
    await press("Disable account");
    await dialogShows("Disable the account of Cy?");
    cy.name = "Cyrus";
    await isStopped();
  });

  it("does not take somebody out of a group that is called otherwise by now", async () => {
    takes(`DELETE /v1/admin/users/${CY}/groups/${EDITORS}`, empty);
    openApp(`/users/${CY}`);
    await press("Remove from Editors");
    await dialogShows("Remove Cy from “Editors”?");
    // Two groups change their names, and the first one found is another one.
    [groups[0]!.name, groups[1]!.name] = ["Support", "Editors"];
    await isStopped();
  });
});

describe("the members of a group (ACL-4, ACL-7)", () => {
  it("adds somebody by their address", async () => {
    cy.groups = [];
    takes(`POST /v1/admin/users/${CY}/groups`, () => (cy.groups.push("Editors"), empty()));
    openApp(`/groups/${EDITORS}`);
    await shows("Nobody is in it yet.");
    await press("Add somebody");
    await dialogShows("They need an account already.");
    await press("Add");
    expect(sent).toEqual([]);
    await pick("Email address", "cy@");
    await press("Add");
    await noDialog();
    expect(sent).toEqual([
      { route: `POST /v1/admin/users/${CY}/groups`, body: { group_id: EDITORS } },
    ]);
    await until(() => expect(rows().join()).toContain("cy@example.com"));
  });

  it("asks before it takes somebody out", async () => {
    takes(`DELETE /v1/admin/users/${CY}/groups/${EDITORS}`, () => ((cy.groups = []), empty()));
    openApp(`/groups/${EDITORS}`);
    await until(() => expect(rows().join()).toContain("cy@example.com"));
    const more = [...main().querySelectorAll<HTMLElement>("tbody button, [role=row] button")];
    await press(nameOf(more.find((b) => b.getAttribute("aria-haspopup"))!));
    await press("Remove from the group");
    await dialogShows("Remove Cy from “Editors”?");
    expect(sent).toEqual([]);
    await press("Remove from the group");
    await shows("Nobody is in it yet.");
    expect(sent).toHaveLength(1);
  });

  it("warns who takes themselves out", async () => {
    const own = id(12);
    api.person = ((person) => (name: string) => ({ ...person(name), id: own }))(api.person);
    api.routes["GET /v1/admin/users"] = () =>
      listOf([{ ...dated(cy), id: own, name: "Ann", email: "ann@example.com" }]);
    openApp(`/groups/${EDITORS}`);
    await until(() => expect(rows().join()).toContain("ann@example.com"));
    const more = [...main().querySelectorAll<HTMLElement>("tbody button, [role=row] button")];
    await press(nameOf(more.find((b) => b.getAttribute("aria-haspopup"))!));
    await press("Remove from the group");
    await dialogShows("This is your own account.");
  });

  it("shows them to nobody who may not see the users", async () => {
    api.permissions.ann = ALL.filter((one) => one !== "user:view");
    openApp(`/groups/${EDITORS}`);
    await shows("May audit_log:view");
    expect(text()).not.toContain("Who is in it");
    expect(api.times("GET /v1/admin/users")).toBe(0);
  });

  it("lets who may only look change nothing", async () => {
    api.permissions.ann = ["group:view", "user:view"];
    openApp(`/groups/${EDITORS}`);
    await until(() => expect(rows().join()).toContain("cy@example.com"));
    expect(buttons(main())).not.toContain("Add somebody");
    expect(main().querySelector("[aria-haspopup=menu]")).toBeNull();
  });
});

describe("users", () => {
  it("finds one by the address, and keeps that out of the history", async () => {
    openApp("/users");
    await shows("cy@example.com");
    const type = (typed: string): void => {
      const box = main().querySelector<HTMLInputElement>("[role=search] input")!;
      box.value = typed;
      box.dispatchEvent(new InputEvent("input", { bubbles: true }));
    };
    type("nobody@");
    await until(() => expect(rows().join()).not.toContain("cy@example.com"));
    expect(location.search).toBe("");
    type("cy@");
    await shows("cy@example.com");
  });

  it("puts somebody into a group (ACL-4)", async () => {
    takes(`POST /v1/admin/users/${CY}/groups`, (body: { group_id: string }) => {
      cy.groups.push(groups.find((g) => g.id === body.group_id)!.name);
      return empty();
    });
    openApp(`/users/${CY}`);
    await shows("Editors");
    await press("Add to a group");
    await dialogShows("Add to a group");
    const select = await field("Group");
    // Only those they are not in.
    await until(() => expect(select.textContent).toContain("Support"));
    expect(select.textContent).not.toContain("Editors");
    await fill("Group", SUPPORT);
    await press("Add");
    await noDialog();
    expect(sent).toEqual([
      { route: `POST /v1/admin/users/${CY}/groups`, body: { group_id: SUPPORT } },
    ]);
    await until(() => expect(find("Remove from Support")).toBeDefined());
  });

  it("asks before it takes somebody out of a group", async () => {
    takes(`DELETE /v1/admin/users/${CY}/groups/${EDITORS}`, () => {
      cy.groups = [];
      return empty();
    });
    openApp(`/users/${CY}`);
    await press("Remove from Editors");
    await dialogShows("Remove Cy from “Editors”?");
    expect(sent).toEqual([]);
    await press("Remove");
    await shows("In no group.");
    expect(sent).toHaveLength(1);
  });

  it("disables an account after a question, and enables it again (ACC-7)", async () => {
    takes(`POST /v1/admin/users/${CY}/disable`, () => ((cy.is_disabled = true), empty()));
    takes(`POST /v1/admin/users/${CY}/enable`, () => ((cy.is_disabled = false), empty()));
    openApp(`/users/${CY}`);
    await press("Disable account");
    await dialogShows("Disable the account of Cy?");
    await press("Disable account");
    await noDialog();
    await shows("Disabled");
    await press("Enable account");
    await dialogShows("Enable the account of Cy?");
    await press("Enable account");
    await noDialog();
    await shows("Active");
    expect(sent.map((s) => s.route.split("/").at(-1))).toEqual(["disable", "enable"]);
  });

  it("does not offer to disable one's own account", async () => {
    const own = id(12);
    api.person = ((person) => (name: string) => ({ ...person(name), id: own }))(api.person);
    api.routes[`GET /v1/admin/users/${own}`] = () =>
      Response.json({ ...dated(cy), id: own, name: "Ann", email_verified: true });
    openApp(`/users/${own}`);
    await shows("Editors");
    await until(() => expect(find("Remove from Editors")).toBeDefined());
    expect(buttons(main())).not.toContain("Disable account");
    await press("Remove from Editors");
    await dialogShows("This is your own account.");
  });
});

describe("the audit log (ADM-12, ADM-13)", () => {
  const entry = (n: number, more: object) => ({
    id: id(200 + n),
    actor_kind: "user",
    actor_user_id: CY,
    actor_name: "Cy",
    actor_email: "cy@example.com",
    created_at: WHEN,
    subject_type: "group",
    subject_id: EDITORS,
    subject_name: "Editors",
    ...more,
  });
  let asked: URLSearchParams[];
  beforeEach(() => {
    asked = [];
    api.routes["GET /v1/admin/audit-log"] = (req) => {
      asked.push(new URL(req.url).searchParams);
      return listOf([
        entry(1, { action: "group.update", changes: { name: "Editors", description: "" } }),
        entry(2, {
          action: "group_membership.add",
          subject_type: "user",
          subject_id: CY,
          subject_name: "Cyrus",
          changes: { group_id: EDITORS, group_name: "Editors" },
        }),
        entry(3, {
          action: "admin.grant",
          actor_kind: "cli",
          actor_name: undefined,
          changes: { group: "Admin", permissions: ["group:view", "user:view"] },
        }),
        entry(5, {
          action: "group_membership.remove",
          subject_type: "user",
          subject_id: id(13),
          subject_name: null,
          changes: { group_id: SUPPORT, group_name: null },
        }),
        entry(6, { action: "group.delete", subject_name: null, changes: { name: "Old ones" } }),
        entry(4, { action: "reciter.create", actor_name: undefined, actor_email: undefined }),
      ]);
    };
  });

  it("says in words what was done, to what, and by whom", async () => {
    openApp("/audit-log");
    await until(() => expect(rows().join("\n")).toMatch(/Added to a group.*Cyrus · Editors.*Cy/));
    const all = rows().join("\n");
    expect(all).toMatch(/Admin rights given at the server.*Admin.*Command line of the server/);
    // What is gone: by the name the log kept, and by none where it kept none (PRV-8).
    expect(all).toMatch(/Group deleted.*Old ones/);
    expect(all).toMatch(
      /Removed from a group.*Somebody whose account is deleted · A group that is deleted/,
    );
    // One that the app does not know yet, by somebody who is gone.
    expect(all).toMatch(/reciter\.create.*Somebody whose account is deleted/);
  });

  it("shows one entry with a way to what it concerns", async () => {
    openApp("/audit-log");
    await until(() => expect(rows().join()).toContain("Editors"));
    await press("Added to a group");
    await dialogShows("Added to a group");
    const links = [...document.querySelectorAll<HTMLAnchorElement>("[role=dialog] a")].map((a) =>
      a.getAttribute("href"),
    );
    expect(links).toEqual([`/users/${CY}`, `/groups/${EDITORS}`]);
  });

  it("takes its filters from the address, and gives them names", async () => {
    openApp(`/audit-log?group=${EDITORS}`);
    await until(() => expect(asked.length).toBeGreaterThan(0));
    expect(asked[0]!.get("subject_type")).toBe("group");
    expect(asked[0]!.get("subject_id")).toBe(EDITORS);
    await shows("Concerns: Editors");
  });

  it("shows what one person changed", async () => {
    openApp(`/audit-log?by=${CY}`);
    await shows("By: Cy");
    expect(asked[0]!.get("actor_user_id")).toBe(CY);
    expect(asked[0]!.has("subject_type")).toBe(false);
  });

  it("filters by the kind of change", async () => {
    openApp("/audit-log");
    await until(() => expect(rows().join()).toContain("Group changed"));
    const select = main().querySelector<HTMLSelectElement>("select")!;
    select.value = "group.update";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await until(() => expect(asked.at(-1)!.get("action")).toBe("group.update"));
    expect(location.search).toBe("?action=group.update");
    await settle();
    expect(text()).toContain("Clear");
  });
});
