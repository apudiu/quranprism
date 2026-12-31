// A text of an Edition from its file to its publication, against a stand-in API that keeps what is changed.
import { File as RealFile } from "node:buffer";

import type { TextVersionView } from "@qp/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  at,
  buttons,
  closeApp,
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
  MAY_ALL,
  NOOR,
  SECOND,
  WHEN,
  aRecord,
  aSource,
  aWorld,
  anEdition,
  serve,
  type World,
} from "~/lib/testing-catalog";
import {
  NEWER,
  TEXT,
  aSurah,
  aText,
  aTextWorld,
  refusal,
  serveQuran,
  serveText,
  type Sent,
  type TextWorld,
} from "~/lib/testing-texts";

const PAGE = `/texts/${TEXT}`;
const NEW = `/editions/${BOOK}/texts/new`;
const GET = `GET /v1/admin/text-versions/${TEXT}`;
const IMPORT = `POST /v1/admin/editions/${BOOK}/text-versions`;
const MAPPING = `POST /v1/admin/editions/${BOOK}/text-mappings`;
let api: FakeAPI;
let world: World;
let own: TextWorld;
let sent: Sent[];

const without = (...rights: string[]): string[] => MAY_ALL.filter((one) => !rights.includes(one));
const actions = (): string[] => buttons(main());
/** The page of the text as it is described here. */
function open(over: Partial<TextVersionView>, path = PAGE): void {
  world.texts = [aText(over)];
  serveText(api, world, TEXT, own, sent);
  Object.assign(world.texts[0]!, over);
  openApp(path);
}
/** Puts a file into a field, as somebody who chooses one. */
async function choose(label: string, file: File): Promise<void> {
  const input = await field(label);
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  // jsdom goes by its own list, which a test cannot fill.
  input.required = false;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
}
const aFile = (body: string, name = "noor.csv", type = "text/csv"): File =>
  new RealFile([body], name, { type }) as unknown as File;

beforeEach(() => {
  vi.stubGlobal("File", RealFile);
  api = fakeBrowser();
  api.permissions.ann = MAY_ALL;
  signedInAs("ann");
  world = aWorld();
  own = aTextWorld();
  sent = [];
  serve(api, world);
  serveQuran(api);
});
afterEach(closeApp);

describe("the texts of an Edition (TRA-10, S77)", () => {
  const texts = (): TextVersionView[] => [
    aText({ id: id(73), version: "3.0", state: "refused", released_at: "2026-09-01T00:00:00Z" }),
    aText({
      id: NEWER,
      version: "2.0",
      released_at: "2026-05-01T00:00:00Z",
      surahs_to_compare: 114,
    }),
    aText({ version: "1.0", state: "published" }),
    aText({
      id: id(74),
      version: "4.0",
      state: "checking",
      passed_at: null,
      released_at: "2026-10-01T00:00:00Z",
      findings: 3,
      open_findings: 1,
    }),
  ];

  it("stand on its page with what each waits for, and which is the newest", async () => {
    world.texts = texts();
    openApp(`/editions/${BOOK}`);
    await shows("Version 2.0");
    const said = await until(() => {
      const all = rows();
      expect(all.some((row) => row.includes("The newest"))).toBe(true);
      return all;
    });
    // By the day of its publisher. Neither a refused one nor one that nobody has checked.
    expect(said.filter((row) => row.includes("The newest"))).toEqual([
      expect.stringContaining("Version 2.0"),
    ]);
    expect(said.find((row) => row.includes("4.0"))).toContain("1 question to answer");
    expect(said.find((row) => row.includes("2.0"))).toContain("114 Surahs to compare");
    expect(said.find((row) => row.includes("1.0"))).toContain("Published");
    expect(find("Import a text", main())?.getAttribute("href")).toBe(NEW);
  });

  it("have a list of all, which can be narrowed to a state", async () => {
    world.texts = texts();
    openApp("/texts");
    await until(() => expect(rows()).toHaveLength(5));
    openApp("/texts?state=checking");
    await until(() => expect(rows()).toHaveLength(2));
    expect(rows()[1]).toContain("4.0");
    expect(rows()[1]).toContain("noor-2015");
  });

  it("offer no import without the right", async () => {
    api.permissions.ann = without("edition:import_text");
    openApp(`/editions/${BOOK}`);
    await shows("Version 1.0");
    expect(actions()).not.toContain("Import a text");
    openApp(NEW);
    await shows("No access");
  });

  it("are the first thing that an Edition lacks", async () => {
    world.texts = [];
    openApp(`/editions/${BOOK}`);
    await shows("None of its texts is published");
    expect(find("Publish", main())).toBeUndefined();
    const list = main().querySelector("ul.list-disc")!;
    expect(list.querySelector("a")?.getAttribute("href")).toBe(NEW);
    // One that is on its way comes before a new one.
    world.texts = [aText()];
    openApp(`/editions/${BOOK}`);
    await shows("None of its texts is published");
    expect(main().querySelector("ul.list-disc a")?.getAttribute("href")).toBe(PAGE);
  });
});

describe("importing a file (TRA-10)", () => {
  /** What arrived, to the last byte. */
  let got: { query: URLSearchParams; body: ArrayBuffer }[];
  const takes = (already_there = false): void => {
    api.routes[IMPORT] = async (req) => {
      got.push({ query: new URL(req.url).searchParams, body: await req.arrayBuffer() });
      return Response.json({ text_version: world.texts[0], already_there });
    };
  };
  beforeEach(() => {
    got = [];
    world.texts = [aText({ state: "importing" })];
    serveText(api, world, TEXT, own, sent);
  });

  it("sends the file as it is, with the day it was fetched", async () => {
    takes();
    openApp(NEW);
    await shows("without a single change");
    const body = '\ufeffsura,aya\r\n1,1," Balo \u200b(fe) "\r\n';
    await choose("File of the publisher", aFile(body));
    await fill("When the file was fetched", "30/10/2026");
    await press("Import");
    await at(PAGE);
    expect([...new Uint8Array(got[0]!.body)]).toEqual([...new TextEncoder().encode(body)]);
    expect(Object.fromEntries(got[0]!.query)).toEqual({ retrieved_on: "2026-10-30" });
  });

  it("sends the version as the publisher writes it", async () => {
    takes();
    openApp(NEW);
    await choose("File of the publisher", aFile("x"));
    await fill("When the file was fetched", "30/10/2026");
    await fill("Version", " 2nd  edition");
    await fill("Released on", "5/1/2026");
    await press("Import");
    await at(PAGE);
    expect(Object.fromEntries(got[0]!.query)).toEqual({
      retrieved_on: "2026-10-30",
      version: " 2nd  edition",
      released_on: "2026-01-05",
    });
  });

  it("says that the very same file is there already, and stays", async () => {
    takes(true);
    openApp(NEW);
    await choose("File of the publisher", aFile("x"));
    await fill("When the file was fetched", "30/10/2026");
    await press("Import");
    await shows("This very file was imported before");
    expect(location.pathname).toBe(NEW);
    expect(find("To that text", main())?.getAttribute("href")).toBe(PAGE);
  });

  it("asks for the day, and takes none that has not come", async () => {
    takes();
    openApp(NEW);
    await choose("File of the publisher", aFile("x"));
    await press("Import");
    expect(got).toEqual([]);
    await fill("When the file was fetched", "30/10/2090");
    await press("Import");
    await settle();
    expect(got).toEqual([]);
  });

  it("sends nothing without its table when that could not be checked (TRA-13)", async () => {
    world.editions = [anEdition({ numbering: "other" })];
    takes();
    api.routes[MAPPING] = () => refusal("internal", 500);
    openApp(NEW);
    await choose("Table of the Ayahs", aFile("good", "map.csv"));
    await shows("Something went wrong on our side");
    await choose("File of the publisher", aFile("x"));
    await fill("When the file was fetched", "30/10/2026");
    await press("Import");
    await shows("Choose the table of the Ayahs, and wait");
    expect(got).toEqual([]);
  });

  it("wants the table first where the Ayahs are counted in another way (TRA-13)", async () => {
    world.editions = [anEdition({ numbering: "other" })];
    takes();
    let isGood = false;
    api.routes[MAPPING] = () =>
      isGood
        ? Response.json({ mapping: "m-1" }, { status: 201 })
        : refusal("mapping_unusable", 422, [
            { location: "line 7", message: "2:286 is there twice" },
            { location: "line 0", message: "2:285 is missing" },
          ]);
    openApp(NEW);
    await choose("File of the publisher", aFile("x"));
    await fill("When the file was fetched", "30/10/2026");
    await press("Import");
    expect(got).toEqual([]);
    await choose("Table of the Ayahs", aFile("bad", "map.csv"));
    await shows("line 7: 2:286 is there twice");
    expect(text()).toContain("2:285 is missing");
    expect(text()).not.toContain("line 0");
    await press("Import");
    expect(got).toEqual([]);
    isGood = true;
    await choose("Table of the Ayahs", aFile("good", "map.csv"));
    await shows("covers every Ayah once");
    await press("Import");
    await at(PAGE);
    expect(got[0]!.query.get("mapping")).toBe("m-1");
  });

  it("forgets the table of the file before when another one is chosen", async () => {
    world.editions = [anEdition({ numbering: "other" })];
    takes();
    let release: () => void = () => undefined;
    const waits = new Promise<void>((resolve) => (release = resolve));
    let count = 0;
    api.routes[MAPPING] = async () => {
      if (++count === 2) await waits;
      return Response.json({ mapping: `m-${count}` }, { status: 201 });
    };
    openApp(NEW);
    await choose("Table of the Ayahs", aFile("first", "map.csv"));
    await shows("covers every Ayah once");
    await choose("File of the publisher", aFile("x"));
    await fill("When the file was fetched", "30/10/2026");
    await choose("Table of the Ayahs", aFile("second", "map.csv"));
    expect(text()).not.toContain("covers every Ayah once");
    await press("Import");
    expect(got).toEqual([]);
    release();
    // Pressed while the table is checked, it goes on by itself, or is pressed once more.
    await settle(100);
    if (got.length === 0) await press("Import");
    await at(PAGE);
    expect(got.map((one) => one.query.get("mapping"))).toEqual(["m-2"]);
  });

  it("takes none for a Source that is being deleted", async () => {
    world.sources = [aSource({ purge_asked_at: WHEN })];
    openApp(NEW);
    await shows("No text can be imported any more");
    expect(main().querySelector("form")).toBeNull();
  });

  it("puts what the API says under the file", async () => {
    api.routes[IMPORT] = () => refusal("text_empty", 422);
    openApp(NEW);
    await choose("File of the publisher", aFile("x"));
    await fill("When the file was fetched", "30/10/2026");
    await press("Import");
    await saidUnder("File of the publisher", "The file is empty.");
  });
});

describe("while a job works", () => {
  it("the page goes on by itself", async () => {
    open({
      state: "importing",
      version: "",
      format: "",
      segment_count: 0,
      passed_at: null,
      created_at: new Date().toISOString(),
    });
    await shows("The program is reading the file");
    Object.assign(world.texts[0]!, {
      state: "checking",
      version: "1.0",
      findings: 2,
      open_findings: 2,
    });
    await shows("2 of 2 questions are open");
    expect(find("Answer the questions", main())?.getAttribute("href")).toBe(`${PAGE}/questions`);
  });

  it("it stops asking once nothing works any more", async () => {
    open({ state: "draft" });
    await shows("Nothing is missing");
    const before = api.times(GET);
    await settle(2500);
    expect(api.times(GET)).toBe(before);
  });

  it("says what to do when it hangs", async () => {
    open({ state: "importing", created_at: "2026-01-01T00:00:00Z" });
    await shows("This takes longer than it should");
    expect(find("Import the file again", main())?.getAttribute("href")).toBe(NEW);
  });
});

describe("a file that cannot be used", () => {
  const problems = [
    { code: "missing", message: "2:286 is not in the file", ayah: "2:286", line: 293 },
    { code: "twice", message: "3:1 is there twice", ayah: "3:1", line: 294 },
  ];

  it("shows line and Ayah, and to ask the publisher", async () => {
    open({ state: "refused", passed_at: null, segment_count: 0, problems, problem_count: 250 });
    await shows("What is wrong with the file");
    expect(rows()[1]).toMatch(/2:286 is not in the file.*293.*2:286/);
    expect(text()).toContain("Change nothing in the file. Send the publisher this list");
    expect(text()).toContain("The first 2 of 250 are shown.");
  });

  it.each([
    ["import_failed", "This is a fault of our program and not of the file"],
    ["same_text", "the same words are there already"],
    ["no_version", "Ask the publisher for the version"],
    ["something_new", "Change nothing in the file"],
  ])("says what to do about %s", async (code, todo) => {
    const problem = { code, message: "It said so" };
    open({ state: "refused", passed_at: null, problems: [problem], problem_count: 1 });
    await shows(todo);
  });
});

describe("a permission that counts only for the newest text (S15)", () => {
  const COMPARE = `GET /v1/admin/text-versions/${TEXT}/comparison`;
  const READY = "Nothing is missing. It can be published.";
  const newer = (): TextVersionView =>
    aText({ id: NEWER, version: "2.0", released_at: "2026-05-01T00:00:00Z" });
  const compared =
    (isSame: boolean, total = {}) =>
    (req: Request) => {
      expect(new URL(req.url).searchParams.get("before")).toBe(NEWER);
      return Response.json({
        before: newer(),
        after: aText(),
        total: { surah: 0, spoken: 0, text: 4, notes: 0, ...total },
        same_words_and_notes: isSame,
        surahs: [],
      });
    };
  /** The older one of two texts. */
  const openOlder = (over: Partial<TextVersionView> = {}, path = PAGE): void => {
    world.texts = [aText(over), newer()];
    serveText(api, world, TEXT, own, sent);
    Object.assign(world.texts[0]!, over);
    openApp(path);
  };
  beforeEach(() => {
    world.records = [aRecord({ only_while_text_is_latest: true })];
  });

  it("stands in the way of an older text with other words, and not of the newest", async () => {
    api.routes[COMPARE] = compared(false, { spoken: 2 });
    openOlder();
    await shows("It cannot be published yet");
    expect(text()).toContain("there is a newer one with other words or notes");
    expect(text()).not.toContain(READY);
    expect(actions()).not.toContain("Publish");
    open({});
    await shows(READY);
    expect(actions()).toContain("Publish");
  });

  it("stands in the way of one that differs in a note alone (S98)", async () => {
    // The note may hide behind a blank in the text: what is counted does not tell.
    api.routes[COMPARE] = compared(false);
    openOlder();
    await shows("there is a newer one with other words or notes");
    expect(actions()).not.toContain("Publish");
  });

  it("holds for an older text with the words and notes of the newest", async () => {
    api.routes[COMPARE] = compared(true);
    openOlder();
    await shows(READY);
    expect(actions()).toContain("Publish");
  });

  it("is said to be unknown when it cannot be found out, and never to be in order", async () => {
    api.routes[COMPARE] = () => refusal("forbidden", 403);
    openOlder();
    await shows(
      "Whether this one still has the words and notes of the newest could not be found out.",
    );
    expect(text()).not.toContain(READY);
    expect(actions()).not.toContain("Publish");
    api.routes[COMPARE] = compared(true);
    await press("Try again");
    await shows(READY);
  });

  it("says of a published text that listeners do not get it", async () => {
    world.editions = [anEdition({ state: "published" })];
    api.routes[COMPARE] = compared(false, { spoken: 2 });
    openOlder({ state: "published" });
    await shows("It is published, but listeners do not get it, for this reason:");
    expect(text()).toContain("there is a newer one with other words or notes");
    openApp(`/editions/${BOOK}`);
    await shows("what is published has other words or notes. Listeners do not get it.");
  });

  it("does not matter where another permission counts for the whole world", async () => {
    world.records.push(aRecord({ id: id(66) }));
    openOlder();
    await shows(READY);
    expect(api.asked).not.toContain(COMPARE);
  });

  it("is said where another one counts for some countries only", async () => {
    world.records.push(aRecord({ id: id(66), worldwide: false, countries: ["FR"] }));
    api.routes[COMPARE] = compared(false, { spoken: 2 });
    openOlder();
    await shows(READY);
    await shows("Where no other permission counts, listeners do not get this text.");
  });
});

describe("publishing a text (SRC-1, SRC-4, S81)", () => {
  it("is offered when nothing is missing, and says what it does", async () => {
    open({});
    await shows("Nothing is missing. It can be published.");
    await press("Publish");
    await dialogShows("Publish version 1.0?");
    expect(dialog()!.textContent).toContain("as soon as its Edition is published too");
    await press("Publish");
    await noDialog();
    expect(sent.map((one) => one.route)).toEqual([`POST /v1/admin/text-versions/${TEXT}/publish`]);
    await shows("but its Edition is not");
  });

  it("names all that is missing, each with its way", async () => {
    world.sources = [aSource({ state: "proposed" })];
    world.records = [];
    world.translators[0]!.is_disabled = true;
    own.surahs = [aSurah(1), aSurah(2, { verdict: "same" })];
    open({ has_mapping: true, surahs_to_compare: 1 });
    await shows("It cannot be published yet");
    const links = [...main().querySelectorAll("ul.list-disc li")].map((li) => [
      li.textContent,
      li.querySelector("a")?.getAttribute("href"),
    ]);
    expect(links).toEqual([
      [expect.stringContaining("Source is not approved"), `/sources/${NOOR}`],
      [
        expect.stringContaining("No permission in force"),
        `/sources/${NOOR}/permissions/new?edition=${BOOK}`,
      ],
      [expect.stringContaining("Translator is disabled"), expect.stringContaining("/translators/")],
      [expect.stringContaining("counts the Ayahs in another way"), `/editions/${BOOK}`],
      [expect.stringContaining("Not every Surah was compared"), `${PAGE}/surahs`],
    ]);
    expect(actions()).not.toContain("Publish");
    expect(find("Compare the Surahs", main())).toBeDefined();
  });

  it("offers no publishing while the Source is not approved, though every Surah is compared", async () => {
    world.sources = [aSource({ state: "proposed" })];
    open({});
    await shows("Source is not approved");
    expect(actions()).not.toContain("Publish");
  });

  it("offers no publishing while Surahs are open to whoever may not see Sources", async () => {
    api.permissions.ann = without("source:view", "edition:import_text");
    own.surahs = [aSurah(1), aSurah(2, { verdict: "same" })];
    open({ surahs_to_compare: 1 });
    await shows("1 Surah still has to be compared");
    await shows("What the Source allows is shown only to staff");
    expect(actions()).not.toContain("Publish");
    own.surahs = [aSurah(1, { verdict: "same" }), aSurah(2, { verdict: "same" })];
    open({});
    await until(() => expect(actions()).toContain("Publish"));
  });

  it("says when the Edition cannot be read, and tries again", async () => {
    const EDITION = `GET /v1/admin/editions/${BOOK}`;
    const answer = api.routes[EDITION]!;
    api.routes[EDITION] = () => refusal("forbidden", 403);
    open({});
    await shows("The Edition could not be read, so what is missing cannot be told.");
    expect(actions()).not.toContain("Publish");
    open({ state: "published" });
    await shows("Whether listeners get this text could not be read.");
    api.routes[EDITION] = answer;
    openApp(PAGE);
    await shows("but its Edition is not");
  });

  it("shows on the page what only the API knew", async () => {
    open({});
    api.routes[`POST /v1/admin/text-versions/${TEXT}/publish`] = () =>
      refusal("permission_missing", 409, [
        { location: "permission.text_display", message: "x" },
        { location: "text.comparison", message: "y" },
      ]);
    await press("Publish");
    await dialogShows("Publish version 1.0?");
    await press("Publish");
    await noDialog();
    await shows("It was not published. This is missing:");
    expect(text()).toContain("Not every Surah was compared");
  });

  it("says so when the text was changed somewhere", async () => {
    open({});
    api.routes[`POST /v1/admin/text-versions/${TEXT}/publish`] = () => refusal("text_damaged");
    await press("Publish");
    await dialogShows("Publish version 1.0?");
    await press("Publish");
    await until(() => expect(dialog()?.textContent).toContain("not as it was imported"));
    await press("Cancel");
    await noDialog();
  });

  it("withdraws with a reason, and says what listeners lose", async () => {
    open({ state: "published" });
    await shows("Published");
    expect(await menu("More")).toContain("Withdraw");
    await press("Withdraw");
    await dialogShows("Withdraw version 1.0?");
    expect(dialog()!.textContent).toContain("Listeners cannot get this text any more, at once");
    await press("Withdraw");
    expect(sent).toEqual([]);
    await fill("Reason", "A line is lost.");
    await press("Withdraw");
    await noDialog();
    expect(sent).toEqual([
      {
        route: `POST /v1/admin/text-versions/${TEXT}/withdraw`,
        body: { reason: "A line is lost." },
      },
    ]);
    await shows("Nobody gets it.");
    await shows("“A line is lost.”");
  });

  it("refuses with a reason, and says that this is final", async () => {
    open({ state: "checking", passed_at: null, findings: 1, open_findings: 1 });
    await shows("1 of 1 questions are open");
    await menu("More");
    await press("Refuse");
    await dialogShows("Refuse version 1.0?");
    expect(dialog()!.textContent).toContain("cannot be taken back");
    await fill("Reason", "Another translator.");
    await press("Refuse");
    await noDialog();
    expect(sent.at(-1)?.body).toEqual({ reason: "Another translator." });
    await shows("This text was refused and is never used.");
  });

  it("leaves whoever may only look without a dead button", async () => {
    api.permissions.ann = ["translator:view"];
    open({ state: "published" });
    await shows("Le Noble Coran");
    await settle();
    expect(actions()).not.toContain("More");
    expect(actions()).not.toContain("Download the file");
    open({ state: "checking", findings: 1, open_findings: 1 });
    await shows("See the questions");
    expect(actions()).not.toContain("Answer the questions");
  });

  it("does not take importing for publishing", async () => {
    api.permissions.ann = without("edition:publish");
    open({});
    await shows("Somebody who may publish texts has to do it");
    expect(actions()).not.toContain("Publish");
    expect(await menu("More")).toContain("Refuse");
  });
});

describe("what a text is", () => {
  it("shows what the file says of itself in its own direction, as text", async () => {
    open({ about: { id: "x", title: "<b>شهاب</b>" } });
    await shows("Title: <b>شهاب</b>");
    expect(main().querySelector("dd b")).toBeNull();
  });

  it("says that a newer one is there", async () => {
    open({ state: "published" });
    world.texts.push(aText({ id: NEWER, version: "2.0", released_at: "2026-08-01T00:00:00Z" }));
    await shows("There is a newer text of this Edition.");
  });

  it("leads to what changed since the older ones", async () => {
    world.texts = [
      aText({ id: NEWER, version: "2.0", released_at: "2026-08-01T00:00:00Z" }),
      aText({ state: "published" }),
      aText({ id: id(75), version: "0.9", state: "refused", segment_count: 0 }),
    ];
    serveText(api, world, NEWER, own, sent);
    openApp(`/texts/${NEWER}`);
    await shows("What changed since version 1.0");
    expect(find("What changed since version 1.0", main())?.getAttribute("href")).toBe(
      `/texts/${NEWER}/changes?before=${TEXT}`,
    );
    expect(text()).not.toContain("since version 0.9");
  });

  it("has a page for one that is not there", async () => {
    api.fail(`GET /v1/admin/text-versions/${SECOND}`, 404, { code: "text_version_not_found" });
    openApp(`/texts/${SECOND}`);
    await shows("All texts");
  });
});
