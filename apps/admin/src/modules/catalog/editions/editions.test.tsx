// Editions, Translators and languages, against a stand-in API that keeps what is changed.
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  at,
  buttons,
  closeApp,
  dialog,
  dialogShows,
  field,
  fill,
  main,
  menu,
  noDialog,
  openApp,
  pick,
  press,
  rows,
  saidUnder,
  shows,
  text,
} from "~/lib/testing-app";
import { fakeBrowser, id, listOf, signedInAs, until, type FakeAPI } from "~/lib/testing";
import {
  BOOK,
  FRENCH,
  LEA,
  MAY_ALL,
  NOOR,
  SECOND,
  WHEN,
  aBlock,
  aRecord,
  aWorld,
  anEdition,
  serve,
  type World,
} from "~/lib/testing-catalog";

const PAGE = `/editions/${BOOK}`;
let api: FakeAPI;
let world: World;
let sent: { route: string; body: unknown }[];

function takes(route: string, then: (body: never) => unknown): void {
  api.routes[route] = async (req) => {
    const typed = await req.text();
    const body: unknown = typed ? JSON.parse(typed) : undefined;
    sent.push({ route, body });
    const answer = then(body as never);
    return answer instanceof Response ? answer : Response.json(answer);
  };
}
const without = (...rights: string[]): string[] => MAY_ALL.filter((one) => !rights.includes(one));
const book = () => world.editions[0]!;
const actions = (): string[] => buttons(main());
const moves = (to: string, state: (typeof world.editions)[0]["state"]): void =>
  takes(`POST /v1/admin/editions/${BOOK}/${to}`, () => Object.assign(book(), { state }));

beforeEach(() => {
  api = fakeBrowser();
  api.permissions.ann = MAY_ALL;
  signedInAs("ann");
  sent = [];
  world = aWorld();
  serve(api, world);
});
afterEach(closeApp);

describe("what is missing before an Edition can be published", () => {
  it("publishes one that lacks nothing, and says where listeners get it", async () => {
    world.blocks = [aBlock()];
    moves("publish", "published");
    openApp(PAGE);
    await shows("Nothing is missing. It can be published.");
    await press("Publish");
    await dialogShows("At present that is: Everywhere except France.");
    expect(sent).toEqual([]);
    await press("Publish");
    await noDialog();
    expect(sent).toHaveLength(1);
    await until(() => expect(actions()).not.toContain("Publish"));
  });

  it("names each thing that is missing, with the way to put it right (SRC-1, SRC-4)", async () => {
    world.sources[0]!.state = "proposed";
    world.records = [aRecord({ uses: ["recording"] })];
    world.translators[0]!.is_disabled = true;
    openApp(PAGE);
    await shows("It cannot be published yet. This is missing:");
    expect(text()).toContain("Its Source is not approved.");
    expect(text()).toContain("No permission in force allows its text to be shown.");
    expect(text()).toContain("Its Translator is disabled.");
    const links = [...main().querySelectorAll("li a")].map((one) => one.getAttribute("href"));
    expect(links).toEqual([
      `/sources/${NOOR}`,
      `/sources/${NOOR}/permissions/new?edition=${BOOK}`,
      `/translators/${LEA}`,
    ]);
    expect(actions()).not.toContain("Publish");
  });

  it.each([
    [{ status: "ended" as const }],
    [{ status: "not_yet" as const }],
    [{ status: "withdrawn" as const }],
    [{ whole_source: false, edition_ids: [SECOND] }],
  ])("does not take a permission with %o for one", async (over) => {
    world.records = [aRecord(over)];
    openApp(PAGE);
    await shows("No permission in force allows its text to be shown.");
    expect(actions()).not.toContain("Publish");
  });

  it("does not say that something is missing which could only not be read", async () => {
    api.fail("GET /v1/admin/permission-records", 500, {});
    openApp(PAGE);
    await shows("Le Noble Coran");
    await shows("Try again");
    expect(text()).not.toContain("This is missing");
    expect(text()).not.toContain("Nothing is missing");
    expect(actions()).not.toContain("Publish");
  });

  it("says what the API found missing meanwhile, and does not call it published", async () => {
    api.fail(`POST /v1/admin/editions/${BOOK}/publish`, 422, {
      code: "permission_missing",
      errors: [
        { location: "permission.text_display", message: "no permission" },
        { location: "translator.enabled", message: "its Translator is disabled" },
      ],
    });
    openApp(PAGE);
    await shows("Nothing is missing.");
    world.records = [];
    await press("Publish");
    await dialogShows("Publish");
    await press("Publish");
    await shows("It was not published, because something is missing by now:");
    expect(text()).toContain("Its Translator is disabled.");
    await until(() => expect(actions()).not.toContain("Publish"));
    expect(text()).not.toContain("Edition published");
  });

  it("tells that a published one is not offered, and why", async () => {
    book().state = "published";
    world.records = [];
    openApp(PAGE);
    await shows("It is published, but listeners do not get it, for this reason:");
    expect(text()).toContain("No permission in force covers this Edition");
  });

  it("tells that a published one is blocked in each of its countries", async () => {
    book().state = "published";
    world.records = [aRecord({ worldwide: false, countries: ["FR"] })];
    world.blocks = [aBlock({ source_id: null, edition_id: BOOK })];
    openApp(PAGE);
    await shows("The permission counts in no country, because each of them is blocked.");
  });

  it("can never be published once its Source is deleted, and offers nothing", async () => {
    Object.assign(world.sources[0]!, { state: "withdrawn", purge_asked_at: WHEN });
    openApp(PAGE);
    await shows("this Edition can never be published.");
    for (const name of ["Publish", "Edit", "Block a country"])
      expect(actions()).not.toContain(name);
    expect(await menu("More")).toEqual(["History"]);
  });
});

describe("its states", () => {
  it("says before it is disabled, and before it is enabled, that it comes back as a draft", async () => {
    book().state = "published";
    moves("disable", "disabled");
    moves("enable", "draft");
    openApp(PAGE);
    await shows("Everywhere");
    await menu("More");
    await press("Disable");
    await dialogShows("When you enable it later it comes back as a draft");
    await press("Disable");
    await noDialog();
    await shows("When it is enabled it comes back as a draft");
    await press("Enable as a draft");
    await dialogShows("It comes back as a draft, also if it was published before.");
    await press("Enable as a draft");
    await noDialog();
    await until(() => expect(actions()).toContain("Publish"));
    expect(sent).toHaveLength(2);
  });

  it("offers the publishing only to who may publish (ADM-15)", async () => {
    api.permissions.ann = without("edition:publish");
    openApp(PAGE);
    await shows("Somebody who may publish Editions can publish it now.");
    expect(actions()).not.toContain("Publish");
    expect(await menu("More")).toEqual(["History", "Disable"]);
  });

  it("shows no dead button to who may only look", async () => {
    api.permissions.ann = ["translator:view"];
    openApp(PAGE);
    await shows("What its Source allows is not shown to you.");
    expect(actions()).not.toContain("More");
    expect(actions()).not.toContain("Edit");
    expect(api.times(`GET /v1/admin/sources/${NOOR}`)).toBe(0);
    expect(api.times("GET /v1/admin/country-blocks")).toBe(0);
  });

  it("says that somebody else was quicker", async () => {
    api.fail(`POST /v1/admin/editions/${BOOK}/publish`, 409, { code: "wrong_state" });
    openApp(PAGE);
    await press("Publish");
    await dialogShows("Publish");
    await press("Publish");
    await shows("Somebody has changed its state meanwhile. Look at it again.");
  });
});

describe("a new Edition", () => {
  it("starts from its Source, and is a draft", async () => {
    takes("POST /v1/admin/editions", (body: object) => {
      world.editions.push(anEdition({ ...body, id: SECOND }));
      return Response.json(world.editions[1], { status: 201 });
    });
    openApp(`/editions/new?source=${NOOR}`);
    await until(async () => expect((await field("Source")).value).toBe("Noor House"));
    await pick("Translator", "Léa");
    await fill("Title", "القرآن الكريم");
    await fill("Short name", "noor-2020");
    await fill("Year", "20");
    await press("Add as a draft");
    await saidUnder("Year", "Enter a year with four digits, or nothing.");
    expect(sent).toEqual([]);
    await fill("Year", "2020");
    await press("Add as a draft");
    await at(`/editions/${SECOND}`);
    expect(sent[0]!.body).toMatchObject({
      source_id: NOOR,
      translator_id: LEA,
      title: "القرآن الكريم",
      slug: "noor-2020",
      year: 2020,
    });
    await shows("Draft");
  });

  it("says at the short name that it is taken", async () => {
    api.fail("POST /v1/admin/editions", 409, { code: "slug_taken" });
    openApp(`/editions/new?source=${NOOR}&translator=${LEA}`);
    await until(async () => expect((await field("Translator")).value).toBe("Léa Martin"));
    await fill("Title", "Le Coran");
    await fill("Short name", "noor-2015");
    await press("Add as a draft");
    await saidUnder("Short name", "This short name is in use already.");
  });

  it("changes only what was changed", async () => {
    takes(`PATCH /v1/admin/editions/${BOOK}`, (body: object) => Object.assign(book(), body));
    openApp(PAGE);
    await press("Edit");
    await dialogShows("Edit");
    await fill("Revised by", "Karim");
    await press("Save");
    await noDialog();
    expect(sent[0]!.body).toEqual({ reviser: "Karim" });
  });
});

describe("Translators", () => {
  it("says in numbers what disabling one does", async () => {
    world.editions = [anEdition({ state: "published" }), anEdition({ id: SECOND })];
    takes(`POST /v1/admin/translators/${LEA}/disable`, () =>
      Object.assign(world.translators[0]!, { is_disabled: true }),
    );
    openApp(`/translators/${LEA}`);
    await shows("Le Noble Coran");
    await menu("More");
    await press("Disable");
    await dialogShows("Disable Léa Martin?");
    await until(() => expect(dialog()!.textContent).toContain("That is 1 published Edition."));
    await press("Disable");
    await noDialog();
    await shows("Nothing of this Translator is offered to listeners.");
  });

  it("adds one in a language, and says that a name is taken", async () => {
    api.fail("POST /v1/admin/translators", 409, { code: "translator_exists" });
    openApp("/translators");
    await until(() => expect(rows().join()).toContain("Léa Martin"));
    await press("New Translator");
    await dialogShows("New Translator");
    const language = await field("Language");
    // Arabic is what is translated.
    expect(language.textContent).not.toContain("Arabic");
    language.value = FRENCH;
    language.dispatchEvent(new Event("change", { bubbles: true }));
    await fill("Name", "Léa Martin");
    await press("Add Translator");
    await saidUnder("Name", "This language has a Translator of this name already.");
  });

  it("shows no dead button to who may only look", async () => {
    api.permissions.ann = ["translator:view"];
    openApp(`/translators/${LEA}`);
    await shows("Le Noble Coran");
    for (const name of ["Edit", "More", "New Edition"]) expect(actions()).not.toContain(name);
  });
});

describe("languages", () => {
  it("never offers to disable Arabic, and says why", async () => {
    openApp("/languages");
    await until(() => expect(rows().join()).toContain("Arabic"));
    expect(text()).toContain("Arabic is always there, and cannot be disabled.");
    const more = actions().filter((name) => name.includes("Arabic"));
    expect(await menu(more[0]!)).toEqual(["Edit", "History"]);
  });

  it("asks before it disables another one", async () => {
    takes(`POST /v1/admin/languages/${FRENCH}/disable`, () =>
      Object.assign(world.languages[1]!, { is_disabled: true }),
    );
    openApp("/languages");
    await until(() => expect(rows().join()).toContain("French"));
    expect(await menu(actions().find((name) => name.includes("French"))!)).toContain("Disable");
    await press("Disable");
    await dialogShows("Listeners can no longer choose it");
    expect(sent).toEqual([]);
    await press("Disable");
    await noDialog();
    await until(() => expect(rows().join("\n")).toMatch(/French.*Disabled/));
  });

  it("adds one, and says that its code is there already", async () => {
    api.fail("POST /v1/admin/languages", 409, { code: "language_exists" });
    openApp("/languages");
    await press("New language");
    await dialogShows("New language");
    await fill("Language code", "fr");
    await fill("Name in English", "French");
    await fill("Name it has itself", "Français");
    (await field("From left to right")).click();
    await press("Add language");
    await saidUnder("Language code", "There is a language with this code already.");
  });
});

describe("what a person may see (ADM-15)", () => {
  it.each([
    ["/sources", "source:view", "Sources"],
    [`/sources/${NOOR}`, "source:view", "Sources"],
    ["/editions", "translator:view", "Editions"],
    [PAGE, "translator:view", "Editions"],
    ["/translators", "translator:view", "Translators"],
    ["/languages", "language:view", "Languages"],
  ])("does not open %s without %s, and has no link to it", async (path, right, link) => {
    api.permissions.ann = without(right);
    openApp(path);
    await shows("No access");
    const links = [...document.querySelectorAll("nav a")].map((one) => one.textContent?.trim());
    expect(links).not.toContain(link);
    expect(links).toContain("Audit log");
  });
});

describe("the log of the catalog (ADM-12)", () => {
  const entry = (n: number, over: object) => ({
    id: id(200 + n),
    created_at: WHEN,
    actor_kind: "user",
    actor_user_id: "ann",
    actor_name: "Ann",
    actor_email: "ann@example.com",
    subject_name: "",
    ...over,
  });
  let asked: URLSearchParams[];
  beforeEach(() => {
    asked = [];
    api.routes["GET /v1/admin/audit-log"] = (req) => {
      asked.push(new URL(req.url).searchParams);
      return Response.json({
        total: 4,
        offset: 0,
        limit: 50,
        items: [
          entry(1, {
            action: "source.withdraw",
            subject_type: "source",
            subject_id: NOOR,
            changes: {
              state: { from: "approved", to: "withdrawn" },
              reason: { from: "Asked them.", to: "They asked us to stop." },
              decided_at: { from: WHEN, to: WHEN },
            },
          }),
          entry(2, {
            action: "country_block.delete",
            subject_type: "country_block",
            subject_id: id(61),
            changes: {
              country: { from: "FR", to: null },
              source_id: { from: NOOR, to: null },
              reason: { from: "A court order.", to: null },
            },
          }),
          entry(3, {
            action: "permission_record.ending",
            actor_kind: "system",
            subject_type: "permission_record",
            subject_id: undefined,
            changes: {
              within_days: 60,
              records: [
                { permission_record_id: id(21), source: "noor-house", days_left: 12, ending: [] },
              ],
            },
          }),
          entry(4, {
            action: "permission_record.create",
            subject_type: "permission_record",
            subject_id: id(21),
            changes: {
              uses: { from: null, to: ["text_display"] },
              worldwide: { from: null, to: false },
              countries: { from: null, to: ["BD", "FR"] },
              valid_from: { from: null, to: "2026-01-01" },
            },
          }),
        ],
      });
    };
  });
  const linksIn = (): (string | null)[] =>
    [...dialog()!.querySelectorAll("a")].map((one) => one.getAttribute("href"));

  it("has words for what was done, and names for what it was done to", async () => {
    openApp("/audit-log");
    await until(() => expect(rows().join("\n")).toMatch(/Source withdrawn.*Noor House/));
    const all = rows().join("\n");
    expect(all).toMatch(/Block of a country lifted.*France, for Noor House/);
    expect(all).toMatch(/Permissions end soon.*All that end soon.*The system/);
    await until(() =>
      expect(rows().join("\n")).toMatch(
        /Permission of a publisher added.*Noor House, from 1 Jan 2026/,
      ),
    );
  });

  it("tells what was before and what is now, and leads to the thing", async () => {
    openApp("/audit-log");
    await until(() => expect(rows().join()).toContain("Noor House"));
    await press("Source withdrawn");
    await dialogShows("Source withdrawn");
    expect(dialog()!.textContent).toMatch(/StateBefore: ApprovedNow: Withdrawn/);
    expect(dialog()!.textContent).not.toContain("decided_at");
    expect(linksIn()).toEqual([`/sources/${NOOR}`]);
  });

  it("shows countries, uses, days and yes or no in words", async () => {
    openApp("/audit-log");
    await until(() => expect(rows().join()).toContain("Permission of a publisher added"));
    await press("Permission of a publisher added");
    await dialogShows("Permission of a publisher added");
    const said = dialog()!.textContent;
    for (const part of ["Show the text", "EverywhereNo", "Bangladesh and France", "1 Jan 2026"]) {
      expect(said).toContain(part);
    }
    expect(linksIn()).toEqual([`/sources/${NOOR}/permissions/${id(21)}`]);
  });

  it.each([
    ["source", NOOR, "source", "Noor House"],
    ["edition", BOOK, "edition", "Le Noble Coran"],
    ["translator", LEA, "translator", "Léa Martin"],
    ["language", FRENCH, "language", "French"],
    ["permission", id(21), "permission_record", "Noor House, from 1 Jan 2026"],
  ])("opens for one %s from its page", async (filter, subject, type, name) => {
    openApp(`/audit-log?${filter}=${subject}`);
    await shows(`Concerns: ${name}`);
    expect(asked[0]!.get("subject_type")).toBe(type);
    expect(asked[0]!.get("subject_id")).toBe(subject);
  });

  it("tells what happened to a text, in words, and leads to it and to its questions", async () => {
    const TEXT = world.texts[0]!.id;
    const FINDING = id(900);
    api.routes["GET /v1/admin/audit-log"] = () =>
      listOf([
        entry(1, {
          action: "text_version.import",
          subject_type: "text_version",
          subject_id: TEXT,
          changes: {
            edition: { from: null, to: "noor-2015" },
            file_sha256: { from: null, to: "ab12" },
            retrieved_on: { from: null, to: "2026-10-30" },
          },
        }),
        entry(2, {
          action: "text_finding.answer",
          subject_type: "text_finding",
          subject_id: FINDING,
          changes: {
            text_version_id: TEXT,
            kind: "reading",
            surah: 2,
            ayah_from: 255,
            answer: { from: null, to: "read" },
            choices: { from: null, to: ["added", "note"] },
            answer_sha256: { from: null, to: "cd34" },
          },
        }),
        entry(3, {
          action: "text_version.compare_surah",
          subject_type: "text_version",
          subject_id: TEXT,
          changes: { surah: 2, verdict: { from: null, to: "not_same" }, ayahs: [1, 5] },
        }),
      ]);
    openApp("/audit-log");
    await until(() =>
      expect(rows().join("\n")).toMatch(/File of a text imported.*noor-2015, Version 1\.0/),
    );
    expect(rows().join("\n")).toMatch(/answered.*2:255: Numbers, signs and brackets/);
    await press("Question about a text answered");
    await dialogShows("Added words");
    expect(dialog()!.textContent).toContain("Sign of a note");
    expect(dialog()!.textContent).not.toMatch(/cd34|text_version_id|ayah_from|choices/);
    expect(linksIn()).toContain(
      `/texts/${TEXT}/questions/one?kind=reading&surah=2&finding=${FINDING}`,
    );
    openApp("/audit-log");
    await until(() => expect(rows().join()).toContain("Surah compared with the publisher"));
    await press("Surah compared with the publisher");
    await dialogShows("Not the same");
    expect(linksIn()).toContain(`/texts/${TEXT}`);
  });

  it("asks for no name that this person may not see", async () => {
    api.permissions.ann = ["audit_log:view"];
    openApp("/audit-log");
    await until(() => expect(rows().join("\n")).toMatch(/Source withdrawn.*A Source/));
    expect(api.asked.filter((one) => /sources|permission-records/.test(one))).toEqual([]);
    await press("Source withdrawn");
    await dialogShows("Source withdrawn");
    expect(linksIn()).toEqual([]);
  });
});
