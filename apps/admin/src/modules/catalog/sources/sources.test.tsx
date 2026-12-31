// Sources, their permissions and their deletion, against a stand-in API that keeps what is changed.
import { File as RealFile } from "node:buffer";

import type { PermissionRecordView } from "@qp/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  at,
  buttons,
  closeApp,
  comeBack,
  dialog,
  dialogShows,
  field,
  fill,
  find,
  main,
  menu,
  noDialog,
  openApp,
  press,
  rows,
  saidUnder,
  settle,
  shows,
  text,
} from "~/lib/testing-app";
import { fakeBrowser, id, signedInAs, until, type FakeAPI } from "~/lib/testing";
import {
  BOOK,
  CEDAR,
  LETTER,
  MAY_ALL,
  NOOR,
  SECOND,
  WHEN,
  aBlock,
  aRecord,
  aSource,
  aWorld,
  anEdition,
  inDays,
  serve,
  type World,
} from "~/lib/testing-catalog";

const NEXT = id(22);
const HOME = `/sources/${NOOR}`;
const PAGE = `${HOME}/permissions/${LETTER}`;
const NEW = `${HOME}/permissions/new`;
const DOCUMENT = `GET /v1/admin/permission-records/${LETTER}/document`;
const PURGE = `POST /v1/admin/sources/${NOOR}/purge`;
const PREVIEW = `GET /v1/admin/sources/${NOOR}/purge`;
const UPLOAD = `POST /v1/admin/sources/${NOOR}/permission-documents`;
const CREATE = `POST /v1/admin/sources/${NOOR}/permission-records`;

let api: FakeAPI;
let world: World;
let sent: { route: string; body: unknown }[];

function takes(route: string, then: (body: never) => unknown): void {
  api.routes[route] = async (req) => {
    const typed = await req.text();
    const body: unknown = typed.startsWith("{") ? JSON.parse(typed) : undefined;
    sent.push({ route, body });
    const answer = then(body as never);
    return answer instanceof Response ? answer : Response.json(answer);
  };
}
const without = (...rights: string[]): string[] => MAY_ALL.filter((one) => !rights.includes(one));
const noor = () => world.sources[0]!;
const actions = (): string[] => buttons(main());

beforeEach(() => {
  api = fakeBrowser();
  api.permissions.ann = MAY_ALL;
  signedInAs("ann");
  sent = [];
  world = aWorld();
  serve(api, world);
});
afterEach(closeApp);

describe("the list", () => {
  it("says of each Source what may be used today, and not only that a permission is there", async () => {
    world.records.push(aRecord({ id: NEXT, source_id: CEDAR, source_slug: "cedar" }));
    openApp("/sources");
    await until(() => expect(rows().join("\n")).toMatch(/Noor House.*Text.*Approved/));
    // In force, and yet nothing of it may be used: nobody approved the Source.
    expect(rows().join("\n")).toMatch(/Cedar Press.*Nothing.*Not decided yet/);
  });

  it("calls nothing allowed that is blocked wherever it counts", async () => {
    world.records = [aRecord({ worldwide: false, countries: ["FR"] })];
    world.blocks = [aBlock({ country: "FR" })];
    openApp("/sources");
    await until(() => expect(rows().join("\n")).toMatch(/Noor House.*Nothing/));
  });

  it("does not say “nothing” when it could not be read", async () => {
    api.fail("GET /v1/admin/permission-records", 500, {});
    openApp("/sources");
    await until(() => expect(rows().join("\n")).toMatch(/Noor House.*Could not be read/));
    expect(rows().join("\n")).not.toContain("Nothing");
    await shows("Which permissions end soon could not be read.");
  });

  it("begins with what ends within 60 days, and shows it (ADM-16)", async () => {
    world.records = [
      aRecord({
        status: "in_force",
        valid_until: inDays(12),
        days_left: 12,
        ending: [{ use: "text_display", edition_id: null, reciter_id: null, countries: [] }],
      }),
    ];
    openApp("/sources");
    await shows("1 permission ends within 60 days.");
    await press("Show what ends");
    await at("/sources?show=ending");
    await until(() => expect(rows().join("\n")).toMatch(/Noor House.*Text.*Ends in 12 days/));
    expect(main().querySelector(`a[href="${PAGE}"]`)).not.toBeNull();
  });

  it("says nothing about an end when nothing ends", async () => {
    openApp("/sources");
    await until(() => expect(rows().join()).toContain("Noor House"));
    expect(text()).not.toContain("within 60 days");
  });

  it("proposes a Source, and goes on to it", async () => {
    takes("POST /v1/admin/sources", (body: object) => {
      world.sources[1] = aSource({ ...world.sources[1]!, ...body });
      return Response.json(world.sources[1], { status: 201 });
    });
    openApp("/sources");
    await press("Propose a Source");
    await dialogShows("Propose a Source");
    await fill("Name", "دار الأرز");
    await fill("Short name", "Not This");
    await fill("Website", "javascript:alert(1)");
    await press("Propose");
    await saidUnder("Short name", "Only small letters, digits");
    await saidUnder("Website", "Enter a web address that begins with");
    expect(sent).toEqual([]);
    await fill("Short name", "dar-al-arz");
    await fill("Website", "https://arz.example");
    const kind = await field("Kind");
    kind.value = "publisher";
    kind.dispatchEvent(new Event("change", { bubbles: true }));
    await press("Propose");
    await at(`/sources/${CEDAR}`);
    expect(sent[0]!.body).toMatchObject({ slug: "dar-al-arz", name: "دار الأرز" });
  });
});

describe("one Source", () => {
  it("answers first what may be used, for what, where and until when", async () => {
    world.records = [aRecord({ valid_until: "2027-03-31", only_while_text_is_latest: true })];
    world.blocks = [aBlock()];
    openApp(HOME);
    await shows("Everywhere except France");
    expect(text()).toContain("Everything of this Source, until 31 Mar 2027");
    expect(text()).toContain("Only while our text is the newest one");
    expect(text()).toContain("Days are those of UTC.");
    expect(main().textContent!.match(/Not allowed/g)).toHaveLength(4);
  });

  it.each([
    [{ state: "proposed" }, "nobody has approved it yet"],
    [{ state: "withdrawn" }, "it was withdrawn"],
    [{ state: "withdrawn", purge_asked_at: WHEN }, "are being deleted"],
  ] as const)("says that nothing may be used with %o, whatever is in force", async (over, why) => {
    Object.assign(noor(), over);
    openApp(HOME);
    await shows(`Nothing of this Source may be used: `);
    expect(text()).toContain(why);
    await shows("No effect: the Source is not approved");
    expect(main().textContent).not.toContain("In force");
    expect(main().textContent).not.toContain("Everywhere, ");
  });

  it("shows its permissions as a history: which follows which, and what ended with it", async () => {
    world.records = [
      aRecord({
        status: "replaced",
        followed_by_id: NEXT,
        valid_until: "2030-01-01",
        withdrawn_at: null,
      }),
      aRecord({ id: NEXT, follows_id: LETTER, valid_from: "2026-06-01" }),
    ];
    openApp(HOME);
    await shows("Follows the one of 1 Jan 2026 to 31 May 2026");
    const all = [...main().querySelectorAll("ol > li")].map((one) => one.textContent);
    expect(all[0]).toContain("from 1 Jun 2026, without an end");
    expect(all[0]).toContain("In force");
    expect(all[1]).toContain("Replaced");
  });

  it("approves only what was ticked in full, with a reason (SRC-2)", async () => {
    noor().state = "proposed";
    takes(`POST /v1/admin/sources/${NOOR}/approve`, () =>
      Object.assign(noor(), { state: "approved" }),
    );
    openApp(HOME);
    await press("Approve");
    await dialogShows("Approve Noor House?");
    const ticks = [...dialog()!.querySelectorAll<HTMLInputElement>("[type=checkbox]")];
    expect(ticks).toHaveLength(5);
    expect(ticks.some((one) => one.checked)).toBe(false);
    for (const one of ticks.slice(0, 4)) one.click();
    await fill("How you checked it", "Called them.");
    await press("Approve");
    expect(sent).toEqual([]);
    ticks[4]!.click();
    await press("Approve");
    await noDialog();
    expect(sent[0]!.body).toEqual({
      criteria: {
        recognised_publisher: true,
        named_translator: true,
        identifiable_edition: true,
        traceable_origin: true,
        no_copy: true,
      },
      reason: "Called them.",
    });
    await shows("Everywhere");
  });

  it("cannot be approved before it says how it describes itself", async () => {
    Object.assign(noor(), { state: "proposed", description: "" });
    openApp(HOME);
    await press("Approve");
    await dialogShows("Without that it cannot be approved.");
    expect(buttons(dialog()!)).not.toContain("Approve");
  });

  it("says in numbers what withdrawing does, before it is done", async () => {
    world.editions = [
      anEdition({ state: "published" }),
      anEdition({ id: SECOND, state: "published" }),
      anEdition({ id: id(53) }),
    ];
    world.records.push(aRecord({ id: NEXT, status: "ended" }));
    takes(`POST /v1/admin/sources/${NOOR}/withdraw`, () =>
      Object.assign(noor(), { state: "withdrawn" }),
    );
    openApp(HOME);
    await shows("Everywhere");
    await menu("More");
    await press("Withdraw");
    await dialogShows("Withdraw Noor House?");
    await until(() =>
      expect(dialog()!.textContent).toContain(
        "This concerns 2 published Editions and 1 permission in force.",
      ),
    );
    await press("Withdraw");
    expect(sent).toEqual([]);
    await fill("Reason", "They asked us to stop.");
    await press("Withdraw");
    await noDialog();
    expect(sent[0]!.body).toEqual({ reason: "They asked us to stop." });
    await shows("Nothing of this Source may be used: it was withdrawn.");
  });

  it("does not make up a number that it could not read", async () => {
    openApp(HOME);
    await shows("Everywhere");
    api.fail("GET /v1/admin/editions", 500, {});
    await menu("More");
    await press("Withdraw");
    await dialogShows("Withdraw Noor House?");
    await until(() =>
      expect(dialog()!.textContent).toContain("How much that is could not be read."),
    );
  });

  it("shows no dead button to who may only look (ADM-15)", async () => {
    api.permissions.ann = ["source:view", "translator:view"];
    openApp(HOME);
    await shows("Everywhere");
    for (const name of [
      "Approve",
      "Edit",
      "Add a permission",
      "Block a country",
      "More",
      "New Edition",
    ]) {
      expect(actions()).not.toContain(name);
    }
  });

  it("offers no change once its deletion was asked for", async () => {
    Object.assign(noor(), { state: "withdrawn", purge_asked_at: WHEN });
    world.blocks = [aBlock()];
    openApp(HOME);
    await shows("A court order.");
    for (const name of ["Approve", "Edit", "Add a permission", "Block a country", "New Edition"]) {
      expect(actions()).not.toContain(name);
    }
    expect(actions().some((name) => name.startsWith("Lift"))).toBe(false);
    expect(await menu("More")).toEqual(["History", "See the deletion"]);
  });

  it("says in a sentence that a right was taken away while the page was open", async () => {
    openApp(HOME);
    await shows("Everywhere");
    await menu("More");
    await press("Withdraw");
    await dialogShows("Withdraw Noor House?");
    api.permissions.ann = ["source:view"];
    api.fail(`POST /v1/admin/sources/${NOOR}/withdraw`, 403, { code: "insufficient_permissions" });
    await fill("Reason", "They asked.");
    await press("Withdraw");
    await shows("You do not have permission.");
    expect(dialog()?.textContent).toContain("You do not have permission.");
    await until(() => expect(actions()).not.toContain("Edit"));
  });

  it("says that somebody else was quicker, and shows what they decided", async () => {
    noor().state = "proposed";
    openApp(HOME);
    await press("Refuse");
    await dialogShows("Refuse Noor House?");
    noor().state = "approved";
    api.fail(`POST /v1/admin/sources/${NOOR}/refuse`, 409, { code: "wrong_state" });
    await fill("Reason", "No answer.");
    await press("Refuse");
    await shows("Somebody has decided about it meanwhile. Look at it again.");
    await until(() => expect(main().textContent).toContain("Everywhere"));
  });

  it("shows texts of a publisher as text, in the direction they are written", async () => {
    noor().description = "<img src=x onerror=alert(1)> نص";
    openApp(HOME);
    await shows("<img src=x onerror=alert(1)> نص");
    expect(main().querySelector("img")).toBeNull();
    const own = [...main().querySelectorAll("[dir=auto]")].some((one) =>
      one.textContent?.includes("onerror"),
    );
    expect(own).toBe(true);
  });

  it("changes only what was changed", async () => {
    takes(`PATCH /v1/admin/sources/${NOOR}`, (body: object) => Object.assign(noor(), body));
    openApp(HOME);
    await press("Edit");
    await dialogShows("Edit");
    noor().url = "https://new.example";
    await fill("Name", "Noor Publishing House");
    await press("Save");
    await noDialog();
    expect(sent[0]!.body).toEqual({ name: "Noor Publishing House" });
  });
});

describe("blocked countries (SRC-8)", () => {
  it("blocks one by its name, with a reason", async () => {
    takes("POST /v1/admin/country-blocks", (body: object) => {
      world.blocks.push(aBlock({ ...body }));
      return Response.json(world.blocks[0], { status: 201 });
    });
    openApp(HOME);
    await shows("Blocked nowhere.");
    await press("Block a country");
    await dialogShows("Block a country");
    const country = await field("Country");
    country.value = "BD";
    country.dispatchEvent(new Event("change", { bubbles: true }));
    await fill("Reason", "Asked by the publisher.");
    await press("Block a country");
    await noDialog();
    expect(sent[0]!.body).toEqual({
      source_id: NOOR,
      country: "BD",
      reason: "Asked by the publisher.",
    });
    await shows("Everywhere except Bangladesh");
  });

  it("asks before it lifts one", async () => {
    world.blocks = [aBlock()];
    takes(`DELETE /v1/admin/country-blocks/${id(61)}`, () => {
      world.blocks.pop();
      return new Response(null, { status: 204 });
    });
    openApp(HOME);
    await press("Lift the block in France");
    await dialogShows("Lift the block in France?");
    expect(dialog()!.textContent).toContain("A court order.");
    expect(sent).toEqual([]);
    await press("Lift");
    await noDialog();
    expect(sent).toHaveLength(1);
    await shows("Blocked nowhere.");
  });
});

describe("one permission", () => {
  const clicked: string[] = [];
  beforeEach(() => {
    clicked.length = 0;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.href);
    });
  });
  afterEach(() => void vi.restoreAllMocks());

  it("asks for a new address of the document at each press, and keeps none", async () => {
    let turn = 0;
    api.routes[DOCUMENT] = () =>
      Response.json({ url: `https://files.example/${++turn}`, expires_at: inDays(0) });
    openApp(PAGE);
    await shows("letter.pdf");
    expect(api.times(DOCUMENT)).toBe(0);
    await press("Download the document");
    await until(() => expect(clicked).toEqual(["https://files.example/1"]));
    await press("Download the document");
    await until(() =>
      expect(clicked).toEqual(["https://files.example/1", "https://files.example/2"]),
    );
    // Coming back an hour later downloads nothing by itself.
    await comeBack();
    expect(clicked).toHaveLength(2);
    expect(main().innerHTML).not.toContain("files.example");
  });

  it("does not offer the document without the right to change Sources", async () => {
    api.permissions.ann = without("source:update");
    openApp(PAGE);
    await shows("Only somebody who may change Sources can open it.");
    expect(actions()).not.toContain("Download the document");
    expect(api.times(DOCUMENT)).toBe(0);
  });

  it("says why the document was not fetched, also when the right is gone", async () => {
    openApp(PAGE);
    await shows("letter.pdf");
    api.permissions.ann = without("source:update");
    api.fail(DOCUMENT, 403, { code: "insufficient_permissions" });
    await press("Download the document");
    await shows("The document could not be fetched. You do not have permission.");
    expect(clicked).toEqual([]);
    await until(() => expect(actions()).not.toContain("Download the document"));
    expect(text()).toContain("The document could not be fetched. You do not have permission.");
  });

  it("cannot be changed, says so, and is withdrawn with a reason", async () => {
    takes(`POST /v1/admin/permission-records/${LETTER}/withdraw`, () =>
      Object.assign(world.records[0]!, {
        status: "withdrawn",
        withdrawn_at: WHEN,
        withdrawn_reason: "They took it back.",
      }),
    );
    openApp(PAGE);
    await shows("Nothing here can be changed.");
    expect(actions()).not.toContain("Edit");
    await menu("More");
    await press("Withdraw");
    await dialogShows("from now on and for good");
    await fill("Reason", "They took it back.");
    await press("Withdraw");
    await noDialog();
    await shows("Withdrawn, for this reason");
    expect(actions()).not.toContain("Add one that follows it");
  });

  it("offers one that follows it only while none does (S68)", async () => {
    world.records[0]!.followed_by_id = NEXT;
    world.records.push(aRecord({ id: NEXT, follows_id: LETTER, valid_from: inDays(30) }));
    openApp(PAGE);
    await shows("It is followed by");
    expect(actions()).not.toContain("Add one that follows it");
  });

  it("is not called in force while its Source is not approved", async () => {
    noor().state = "proposed";
    openApp(PAGE);
    await shows("No effect: the Source is not approved");
    expect(main().textContent).not.toContain("In force");
  });
});

/** Chooses a file, as somebody at the picker of the system does. */
async function choose(name: string, type = "application/pdf", size = 1000): Promise<void> {
  const input = await until(() => {
    const found = main().querySelector<HTMLInputElement>("input[type=file]");
    expect(found).not.toBeNull();
    return found!;
  });
  // That of jsdom cannot be sent by the fetch of these tests.
  const file = new RealFile([new Uint8Array(size)], name, { type });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  // jsdom goes by its own list, which a test cannot fill.
  input.required = false;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
}
async function tick(label: string): Promise<void> {
  // Its explanation stands in the same label.
  const box = await until(() => {
    const found = [...main().querySelectorAll("label")].find((l) =>
      l.textContent.startsWith(label),
    );
    expect(found?.control, label).toBeTruthy();
    return found!.control!;
  });
  box.click();
  await settle();
}

describe("a new permission", () => {
  beforeEach(() => {
    takes(UPLOAD, () => ({ document: "doc-1", content_type: "application/pdf", bytes: 1000 }));
    takes(CREATE, (body: Partial<PermissionRecordView>) => {
      const record = aRecord({ id: NEXT, ...body });
      world.records.push(record);
      return Response.json(record, { status: 201 });
    });
  });
  const created = () => sent.filter(({ route }) => route === CREATE).map(({ body }) => body);

  async function fillAll(): Promise<void> {
    await choose("contract.pdf");
    await tick("Show the text");
    await tick("Everything of this Source");
    await tick("In the whole world");
    await fill("First day", "2026-03-01");
    await fill("How the publisher is named", "© Noor House");
  }

  it("shows all of it once more, and saves only after that", async () => {
    openApp(NEW);
    await fillAll();
    await press("Check it");
    await dialogShows("Is this what the document says?");
    const summary = dialog()!.textContent!;
    for (const part of [
      "contract.pdf",
      "Show the text",
      "Everything of this Source",
      "Everywhere",
      "from 1 Mar 2026, without an end",
      "© Noor House",
      "It cannot be changed after you save it",
    ]) {
      expect(summary).toContain(part);
    }
    expect(created()).toEqual([]);
    await press("Change something");
    await noDialog();
    expect(created()).toEqual([]);
    expect((await field("How the publisher is named")).value).toBe("© Noor House");
    await press("Check it");
    await dialogShows("Is this what the document says?");
    await press("Save the permission");
    await at(HOME);
    expect(created()).toEqual([
      {
        document: "doc-1",
        document_name: "contract.pdf",
        uses: ["text_display"],
        whole_source: true,
        worldwide: true,
        valid_from: "2026-03-01",
        valid_until: null,
        only_while_text_is_latest: false,
        credit: "© Noor House",
        update_duties: "",
      },
    ]);
    // One upload, for a form that was sent twice.
    expect(api.times(UPLOAD)).toBe(1);
  });

  it("asks for each answer, and ticks nothing by itself", async () => {
    openApp(NEW);
    await choose("contract.pdf");
    const on = [...main().querySelectorAll<HTMLInputElement>("[type=checkbox], [type=radio]")];
    expect(on.length).toBeGreaterThan(8);
    expect(on.some((one) => one.checked)).toBe(false);
    await press("Check it");
    await shows("Tick at least one.");
    expect(dialog()).toBeNull();
    expect(created()).toEqual([]);
  });

  it("does not take “certain Editions” or “certain countries” without any", async () => {
    openApp(NEW);
    await fillAll();
    await tick("Only certain Editions");
    await tick("Only in certain countries");
    await press("Check it");
    await shows("Choose at least one Edition.");
    await shows("Choose at least one country.");
    expect(dialog()).toBeNull();
  });

  it("says beside the document what was refused, by the browser and by the API", async () => {
    openApp(NEW);
    await choose("contract.docx", "application/msword");
    await until(() => expect(main().textContent).toMatch(/contract\.docx|other kind|kind/i));
    expect(api.times(UPLOAD)).toBe(0);
    api.fail(UPLOAD, 422, { code: "document_unusable" });
    await choose("empty.pdf");
    await shows("This is no whole PDF, JPEG, PNG or saved mail (.eml).");
    await press("Check it");
    expect(dialog()).toBeNull();
  });

  it("uploads it again when the network was away", async () => {
    api.fail(UPLOAD, 503, { code: "files_unavailable" });
    openApp(NEW);
    await choose("contract.pdf");
    await shows("The file was not uploaded.");
    takes(UPLOAD, () => ({ document: "doc-2", content_type: "application/pdf", bytes: 1000 }));
    await tick("Show the text");
    await tick("Everything of this Source");
    await tick("In the whole world");
    await fill("First day", "2026-03-01");
    await fill("How the publisher is named", "© Noor House");
    await press("Check it");
    await dialogShows("Is this what the document says?");
    await press("Save the permission");
    await at(HOME);
    expect(created()[0]).toMatchObject({ document: "doc-2" });
  });

  it("says that following an older one ends it for good, before and in the summary (S68)", async () => {
    world.records[0]!.uses = ["text_display", "recording"];
    openApp(`${NEW}?follows=${LETTER}`);
    await shows("ends for good on the day before this one begins. It does not come back");
    await fillAll();
    await press("Check it");
    await dialogShows("Is this what the document says?");
    expect(dialog()!.textContent).toContain(
      "The older one (from 1 Jan 2026, without an end) ends for good on 28 Feb 2026.",
    );
    expect(dialog()!.textContent).toContain("Then this is over: Have the text read aloud.");
    await press("Save the permission");
    await at(HOME);
    expect(created()[0]).toMatchObject({ follows_id: LETTER });
  });

  it("does not let two follow the same one", async () => {
    world.records[0]!.followed_by_id = NEXT;
    openApp(`${NEW}?follows=${LETTER}`);
    await shows("Another permission follows that one already.");
    expect(actions()).not.toContain("Check it");
  });

  it("says that it has no effect yet, or none any more", async () => {
    noor().state = "proposed";
    openApp(NEW);
    await fillAll();
    await fill("Last day", inDays(-1));
    await press("Check it");
    await dialogShows("Is this what the document says?");
    expect(dialog()!.textContent).toContain("Its last day is over already, so it allows nothing.");
    expect(dialog()!.textContent).toContain("It has no effect before the Source is approved.");
  });

  it("begins with the Edition that somebody came from", async () => {
    openApp(`${NEW}?edition=${BOOK}`);
    await until(() => expect(main().textContent).toContain("Le Noble Coran"));
    expect((await field("Only certain Editions")).checked).toBe(true);
  });

  it("does not open without the right", async () => {
    api.permissions.ann = without("source:update");
    openApp(NEW);
    await shows("No access");
    expect(main().querySelector("form")).toBeNull();
  });
});

describe("deleting for good (SRC-19)", () => {
  const DELETE = `${HOME}/delete`;
  beforeEach(() => {
    noor().state = "withdrawn";
    api.routes[PREVIEW] = () =>
      Response.json({
        source: noor(),
        files: 7,
        bytes: 5_000_000,
        tables: [
          { table: "permission_records", effect: "withdrawn", rows: 2 },
          { table: "editions", effect: "disabled", rows: 1 },
          { table: "text_versions", effect: "deleted", rows: 3 },
        ],
      });
    takes(PURGE, () => Object.assign(noor(), { purge_asked_at: new Date().toISOString() }));
  });

  it("shows what goes and what stays, and does nothing before the short name is typed", async () => {
    openApp(DELETE);
    await shows("7 files, 5 MB together");
    for (const part of [
      "3 are deleted",
      "1 are disabled for good",
      "2 are withdrawn, and their documents stay",
      "The permissions with their documents",
    ]) {
      expect(text()).toContain(part);
    }
    await press("Delete for good");
    await dialogShows("This cannot be undone or stopped");
    const go = () => find("Delete for good", dialog()!) as HTMLButtonElement;
    const label = [...dialog()!.querySelectorAll("label")][0]!.textContent!.trim();
    go().click();
    await settle();
    expect(sent).toEqual([]);
    await fill(label, "cedar");
    go().click();
    await settle();
    expect(sent).toEqual([]);
    await fill(label, "noor-house");
    await press("Delete for good");
    await noDialog();
    expect(sent).toEqual([{ route: PURGE, body: { slug: "noor-house" } }]);
    await shows("It is being deleted");
  });

  it.each(["approved", "proposed"] as const)("is not offered while it is %s", async (state) => {
    noor().state = state;
    openApp(DELETE);
    await shows("Withdraw or refuse this Source first.");
    expect(actions()).not.toContain("Delete for good");
    expect(api.times(PREVIEW)).toBe(0);
  });

  it("does not open without its own right", async () => {
    api.permissions.ann = without("source:purge");
    openApp(DELETE);
    await shows("No access");
    expect(api.times(PREVIEW)).toBe(0);
    openApp(HOME);
    await shows("it was withdrawn");
    expect(await menu("More")).not.toContain("Delete its texts and recordings");
  });

  it("says since when it runs, and offers it again only when it hangs", async () => {
    noor().purge_asked_at = new Date(Date.now() - 30_000).toISOString();
    openApp(DELETE);
    await shows("It is being deleted");
    expect(text()).toContain("For less than a minute");
    expect(actions()).not.toContain("Start it again");
    noor().purge_asked_at = new Date(Date.now() - 11 * 60_000).toISOString();
    openApp(DELETE);
    await shows("For 11 minutes");
    takes(PURGE, () => noor());
    await press("Start it again");
    await dialogShows("Start the deletion of Noor House again?");
    const label = [...dialog()!.querySelectorAll("label")][0]!.textContent!.trim();
    await fill(label, "noor-house");
    await press("Start it again");
    await noDialog();
    expect(sent).toEqual([{ route: PURGE, body: { slug: "noor-house" } }]);
    await until(() => expect(actions()).not.toContain("Start it again"));
  });

  it("says when it is done, and how long it took", async () => {
    Object.assign(noor(), {
      purge_asked_at: "2026-11-02T04:00:00Z",
      purged_at: "2026-11-02T04:03:10Z",
    });
    openApp(DELETE);
    await shows("Everything was deleted");
    expect(text()).toContain("It took 3 minutes");
    expect(actions()).not.toContain("Start it again");
  });
});
