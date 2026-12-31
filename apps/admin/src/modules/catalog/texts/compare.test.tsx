// Comparing a text with its publisher, and with an older one, against a stand-in API.
import type { TextChange } from "@qp/api-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  at,
  closeApp,
  dialogShows,
  fill,
  find,
  main,
  noDialog,
  openApp,
  press,
  rows,
  settle,
  shows,
  text,
} from "~/lib/testing-app";
import { fakeBrowser, listOf, signedInAs, until, type FakeAPI } from "~/lib/testing";
import { MAY_ALL, aWorld, serve, type World } from "~/lib/testing-catalog";
import {
  ARABIC_OF,
  NEWER,
  TEXT,
  aSegment,
  aSurah,
  aText,
  aTextWorld,
  refusal,
  serveQuran,
  serveText,
  type Sent,
  type TextWorld,
} from "~/lib/testing-texts";

import { nextToCompare, toCompare } from "./surahs";

const BASE = `/texts/${TEXT}/surahs`;
const SAVE = (surah: number): string =>
  `POST /v1/admin/text-versions/${TEXT}/surahs/${surah}/comparison`;
let api: FakeAPI;
let world: World;
let own: TextWorld;
let sent: Sent[];

function rawOf(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  for (const tag of copy.querySelectorAll("[data-tag]")) tag.remove();
  return copy.textContent;
}
const ayahs = (): (string | null)[] =>
  [...main().querySelectorAll("[data-ayah]")].map((one) => one.getAttribute("data-ayah"));

beforeEach(() => {
  api = fakeBrowser();
  api.permissions.ann = MAY_ALL;
  signedInAs("ann");
  world = aWorld();
  world.texts = [aText()];
  own = aTextWorld({
    surahs: [aSurah(1), aSurah(2, { odd_ayahs: [5], stands_out: true }), aSurah(3)],
    segments: [1, 2, 3].flatMap((surah) => [
      ...[1, 2, 3].map((n) => aSegment(n, ` Balo ${surah}:${n}\u00a0`, { surah })),
      // Joined by the translator: it is there for 4 and for 5.
      aSegment(4, `Zumi ${surah}`, { surah, ayah_to: 5, notes_raw: "[1] Fe" }),
      ...[6, 7].map((n) => aSegment(n, `Balo ${surah}:${n}`, { surah })),
    ]),
  });
  serve(api, world);
  serveQuran(api);
  sent = serveText(api, world, TEXT, own);
});
afterEach(closeApp);

/** Ticks every Ayah as compared. */
async function looks(): Promise<void> {
  await until(() => expect(main().querySelector("input[type=checkbox]")).not.toBeNull());
  for (const box of main().querySelectorAll<HTMLInputElement>("input[type=checkbox]")) box.click();
  await settle();
}
async function verdict(says: "same" | "not_same"): Promise<void> {
  main().querySelector<HTMLInputElement>(`input[name=verdict][value=${says}]`)!.click();
  await settle();
}

describe("the 114 Surahs (S81)", () => {
  it("show their length beside the Arabic, what stands out, and what is open", async () => {
    Object.assign(own.surahs[2]!, { verdict: "same", same_as: NEWER });
    openApp(BASE);
    await until(() => expect(rows()[1]).toContain("Al-Fatihah"));
    expect(rows()[1]).toMatch(/1 Al-Fatihah.*To compare.*200.*210.*7/);
    expect(rows()[1]).not.toContain("stands out");
    expect(rows()[2]).toContain("Length stands out");
    expect(rows()[3]).toContain("The same words were compared in an earlier version");
    expect(text()).toContain("1 of 3 are compared");
    expect(find("Compare the next Surah", main())?.getAttribute("href")).toBe(`${BASE}/1`);
    openApp(`${BASE}?show=odd`);
    await until(() => expect(rows()).toHaveLength(2));
  });

  it("wait for the text", async () => {
    world.texts = [aText({ state: "checking", segment_count: 0 })];
    openApp(BASE);
    await shows("There is no text to compare yet");
    expect(api.asked).not.toContain(`GET /v1/admin/text-versions/${TEXT}/surahs`);
  });
});

describe("comparing one Surah (S81)", () => {
  it("shows the Ayahs to compare and those that stand out, Arabic and text side by side", async () => {
    openApp(`${BASE}/2`);
    await until(() => expect(ayahs()).toEqual(["2:1", "2:4", "2:7"]));
    const [first, second] = main().querySelectorAll("[data-ayah]");
    await until(() => expect(first!.querySelector(".verse")?.textContent).toBe(ARABIC_OF(2, 1)));
    expect(rawOf(first!.querySelector("[data-raw]")!)).toBe(" Balo 2:1\u00a0");
    // Ayah 5 stands out, and is in the passage of 4.
    expect(second!.textContent).toContain("Its length stands out");
    expect(second!.querySelectorAll(".verse")).toHaveLength(2);
    expect([...second!.querySelectorAll("[data-raw]")].map(rawOf)).toEqual(["Zumi 2", "[1] Fe"]);
    expect(text()).toContain("clearly another length than usual");
  });

  it("wants each of them looked at, and with what", async () => {
    openApp(`${BASE}/1`);
    await until(() => expect(ayahs()).toHaveLength(3));
    expect(main().querySelectorAll("input:checked")).toHaveLength(0);
    await verdict("same");
    await fill("Compared with", "The book, page 1");
    await press("Save");
    await settle();
    expect(sent).toEqual([]);
    await looks();
    await fill("Compared with", "");
    await press("Save");
    await settle();
    expect(sent).toEqual([]);
  });

  it("saves the Surah that was shown, and goes to the next with nothing chosen", async () => {
    openApp(`${BASE}/2`);
    await looks();
    await fill("Compared with", " The book, page 12 ");
    await verdict("same");
    await press("Save");
    await at(`${BASE}/3`);
    expect(sent).toEqual([
      { route: SAVE(2), body: { verdict: "same", compared_with: " The book, page 12 " } },
    ]);
    await until(() => expect(ayahs()).toEqual(["3:1", "3:4", "3:7"]));
    expect(main().querySelectorAll("input:checked")).toHaveLength(0);
    // The heading has the focus, so that whoever works by keyboard goes on from there.
    expect(document.activeElement?.textContent).toBe("3 Ali ʿImran");
    // What was written for the last one comes only when somebody wants it.
    expect(main().querySelector<HTMLInputElement>("input[name=compared_with]")!.value).toBe("");
    await press("Write the same as you did last:  The book, page 12");
    await looks();
    await verdict("same");
    await press("Save");
    // Behind it nothing is open: from the start again.
    await at(`${BASE}/1`);
    expect(sent[1]).toEqual({
      route: SAVE(3),
      body: { verdict: "same", compared_with: " The book, page 12 " },
    });
    await looks();
    await fill("Compared with", "The book");
    await verdict("same");
    await press("Save");
    await at(BASE);
    await shows("Every Surah is compared");
    await shows("3 of 3 are compared");
  });

  it("asks once more before it ends the text for good", async () => {
    openApp(`${BASE}/1`);
    await looks();
    await fill("Compared with", "The book");
    await verdict("not_same");
    await press("Save");
    await dialogShows("Refuse this text for good?");
    await press("Cancel");
    await noDialog();
    expect(sent).toEqual([]);
    await press("Save");
    await dialogShows("Refuse this text for good?");
    await press("Refuse the text");
    await at(`/texts/${TEXT}`);
    expect(sent).toEqual([
      { route: SAVE(1), body: { verdict: "not_same", compared_with: "The book" } },
    ]);
    await shows("This text was refused");
  });

  it("does not write over what somebody else found meanwhile", async () => {
    openApp(`${BASE}/1`);
    await looks();
    await fill("Compared with", "The book");
    await verdict("same");
    Object.assign(own.surahs[0]!, {
      verdict: "same",
      compared_with: "The web page",
      compared_at: "2026-12-01T00:00:00Z",
      compared_by_name: "Bea",
    });
    await press("Save");
    await shows("Compared with: The web page");
    expect(sent).toEqual([]);
  });

  it("shows what was compared, and can be done again", async () => {
    Object.assign(own.surahs[0]!, {
      verdict: "same",
      compared_with: "The web page",
      compared_at: "2026-12-01T00:00:00Z",
      compared_by_name: "Bea",
    });
    openApp(`${BASE}/1`);
    await shows("Compared with: The web page");
    expect(text()).toContain("by Bea");
    expect(main().querySelector("form")).toBeNull();
    await press("Compare it again");
    await until(() => expect(main().querySelector("form")).not.toBeNull());
  });

  it("offers nothing to whoever may only look, nor for a published text", async () => {
    api.permissions.ann = ["translator:view"];
    openApp(`${BASE}/1`);
    await until(() => expect(ayahs()).toHaveLength(3));
    expect(main().querySelector("form")).toBeNull();
    api.permissions.ann = MAY_ALL;
    world.texts[0]!.state = "published";
    openApp(`${BASE}/1`);
    await until(() => expect(ayahs()).toHaveLength(3));
    expect(main().querySelector("form")).toBeNull();
  });

  it("says beside the others when an Ayah to compare has no text", async () => {
    own.segments = own.segments.filter((one) => one.surah !== 1 || one.ayah_from !== 7);
    openApp(`${BASE}/1`);
    await until(() => expect(ayahs()).toEqual(["1:1", "1:4", "1:7"]));
    const last = main().querySelectorAll("[data-ayah]")[2]!;
    expect(last.textContent).toContain("This Ayah is in no passage of the text.");
    expect(text()).toContain("I have compared 1:7 with the publisher");
  });

  it("offers to write the same only of what this person compared", async () => {
    const compared = (surah: number, over: object): void =>
      void Object.assign(own.surahs[surah - 1]!, { verdict: "same", ...over });
    compared(1, {
      compared_with: "What Bea had",
      compared_at: "2026-12-03T00:00:00Z",
      compared_by: "bea",
    });
    openApp(`${BASE}/3`);
    await until(() => expect(ayahs()).toHaveLength(3));
    expect(text()).not.toContain("What Bea had");
    // Nor what came with an earlier version.
    compared(2, {
      compared_with: "The old book",
      compared_at: "2026-12-04T00:00:00Z",
      compared_by: "ann",
      same_as: NEWER,
    });
    openApp(`${BASE}/3`);
    await until(() => expect(ayahs()).toHaveLength(3));
    expect(text()).not.toContain("Write the same");
    compared(2, { same_as: null });
    openApp(`${BASE}/3`);
    await shows("Write the same as you did last: The old book");
  });

  it("keeps what was typed when the right is taken away", async () => {
    openApp(`${BASE}/1`);
    await looks();
    await fill("Compared with", "The book");
    await verdict("same");
    api.permissions.ann = MAY_ALL.filter((one) => one !== "edition:import_text");
    api.routes[SAVE(1)] = () => refusal("insufficient_permissions", 403);
    await press("Save");
    await shows("You may not compare any more, so this cannot be saved.");
    expect(main().querySelector<HTMLInputElement>("input[name=compared_with]")!.value).toBe(
      "The book",
    );
    expect(find("Save", main())).toBeUndefined();
  });

  it("shows the whole Surah when somebody asks for it", async () => {
    openApp(`${BASE}/1`);
    await until(() => expect(ayahs()).toHaveLength(3));
    await press("Show");
    await until(() => expect(ayahs()).toHaveLength(3 + 6));
  });

  it("says so when an Ayah is in no passage", () => {
    const found = toCompare(aSurah(1, { compare: [1, 7], odd_ayahs: [2, 7] }), [
      { ...aSegment(1, "x", { ayah_to: 2 }), id: "1:1" },
    ]);
    expect(found.map(({ ayah, isOdd, segment }) => [ayah, isOdd, segment?.id])).toEqual([
      [1, true, "1:1"],
      [7, true, undefined],
    ]);
  });

  it("goes on behind the Surah that is done", () => {
    const all = [1, 2, 3].map((n) => aSurah(n, { verdict: n === 3 ? "same" : null }));
    expect(nextToCompare(all)?.surah).toBe(1);
    expect(nextToCompare(all, 1)?.surah).toBe(2);
    expect(nextToCompare(all, 2)?.surah).toBe(1);
    expect(nextToCompare([all[2]!], 0)).toBeUndefined();
  });
});

describe("a newer text beside an older one (ADM-18)", () => {
  const HERE = `/texts/${NEWER}/changes?before=${TEXT}`;
  const COMPARE = `GET /v1/admin/text-versions/${NEWER}/comparison`;
  const count = (surah: number, spoken: number, words: number, notes: number) => ({
    surah,
    spoken,
    text: words,
    notes,
  });
  const change = (over: Partial<TextChange>): TextChange => ({
    surah: 2,
    ayah_from: 3,
    ayah_to: 3,
    change: "spoken",
    passages_differ: false,
    with_added_differs: true,
    without_added_differs: true,
    before: [],
    after: [],
    words: [],
    notes: [],
    ...over,
  });
  let changes: TextChange[];
  let asked: URLSearchParams[];
  beforeEach(() => {
    asked = [];
    changes = [
      change({
        // What the API sends where neither text has notes, against its own description.
        notes: null as unknown as [],
        words: [
          { op: "same", text: "Balo " },
          { op: "removed", text: "zumi" },
          { op: "added", text: "fe\u00a0gosume" },
          { op: "same", text: " <b>tar</b>." },
        ],
      }),
    ];
    api.routes[COMPARE] = (req) => {
      expect(new URL(req.url).searchParams.get("before")).toBe(TEXT);
      return Response.json({
        before: aText(),
        after: aText({ id: NEWER, version: "2.0" }),
        total: count(0, 1, 3, 2),
        surahs: [count(1, 0, 3, 0), count(2, 1, 0, 2)],
      });
    };
    api.routes[`GET /v1/admin/text-versions/${NEWER}/changes`] = (req) => {
      asked.push(new URL(req.url).searchParams);
      return listOf(changes);
    };
  });

  it("counts for each Surah whether words that are read have changed", async () => {
    openApp(HERE);
    await shows("Version 2.0 beside 1.0");
    await until(() => expect(rows()[2]).toContain("Al-Baqarah"));
    expect(rows()[1]).toMatch(/1 Al-Fatihah.*0.*3.*0/);
    expect(rows()[2]).toMatch(/2 Al-Baqarah.*1.*0.*2/);
    expect(find("2 Al-Baqarah", main())?.getAttribute("href")).toBe(`${HERE}&surah=2`);
  });

  it("shows what went and what came, not by colour alone, and changes no letter", async () => {
    openApp(`${HERE}&surah=2&change=spoken`);
    const laid = await until(() => {
      const found = main().querySelector("[data-laid]");
      expect(found).not.toBeNull();
      return found!;
    });
    expect(Object.fromEntries(asked.at(-1)!)).toMatchObject({
      before: TEXT,
      surah: "2",
      change: "spoken",
    });
    const [went, came] = [laid.querySelector("del")!, laid.querySelector("ins")!];
    expect(rawOf(went)).toBe("zumi");
    expect(rawOf(came)).toBe("fe\u00a0gosume");
    expect(went.className).toContain("line-through");
    expect(went.textContent).toContain("Only in the older text:");
    expect(came.className).toContain("underline");
    expect(came.textContent).toContain("Only in the newer text:");
    expect(came.textContent).toContain("no-break blank");
    expect(rawOf(laid)).toBe("Balo zumife\u00a0gosume <b>tar</b>.");
    expect(laid.querySelector("b")).toBeNull();
    expect(text()).toContain("Words that are read aloud have changed");
  });

  it("says who reads something else, and which Ayahs are joined now", async () => {
    changes = [
      change({
        without_added_differs: false,
        passages_differ: true,
        before: [aSegment(3, "x", { surah: 2 }), aSegment(4, "x", { surah: 2 })],
        after: [aSegment(3, "x", { surah: 2, ayah_to: 4 })],
      }),
    ];
    openApp(HERE);
    await shows("A narrator who reads the added words aloud reads something else now.");
    expect(text()).toContain("before 2:3, 2:4, now 2:3-4.");
  });

  it("shows what changed in the notes", async () => {
    changes = [
      change({
        change: "notes",
        words: [{ op: "same", text: "Balo" }],
        notes: [
          { op: "same", text: "[1] " },
          { op: "removed", text: "Gosu" },
          { op: "added", text: "Fe" },
        ],
      }),
    ];
    openApp(HERE);
    await until(() => expect(main().querySelectorAll("[data-laid]")).toHaveLength(2));
    const notes = main().querySelectorAll("[data-laid]")[1]!;
    expect(rawOf(notes.querySelector("del")!)).toBe("Gosu");
    expect(rawOf(notes.querySelector("ins")!)).toBe("Fe");
    expect(text()).not.toContain("look the same");
  });

  it("shows no notes where there are only line ends between passages without any", async () => {
    changes = [
      change({
        passages_differ: true,
        words: [{ op: "same", text: "Balo" }],
        notes: [{ op: "removed", text: "\n\n" }],
      }),
    ];
    openApp(HERE);
    await until(() => expect(main().querySelectorAll("[data-laid]")).toHaveLength(1));
    expect(main().querySelector("[data-change]")!.textContent).not.toContain("Notes");
  });

  it("says why a word stands there twice when it only looks the same", async () => {
    changes = [
      change({
        words: [
          { op: "removed", text: "Ba\u0301lo" },
          { op: "added", text: "B\u00e1lo" },
        ],
      }),
    ];
    openApp(HERE);
    await shows("Some words stand here twice and look the same.");
    expect(rawOf(main().querySelector("del")!)).toBe("Ba\u0301lo");
    expect(rawOf(main().querySelector("ins")!)).toBe("B\u00e1lo");
  });

  it("says when nothing is different, and when a text is not made", async () => {
    api.routes[COMPARE] = () =>
      Response.json({ before: aText(), after: aText(), total: count(0, 0, 0, 0), surahs: [] });
    openApp(HERE);
    await shows("Nothing is different");
    api.routes[COMPARE] = () => refusal("wrong_state");
    openApp(HERE);
    await shows("One of the two texts is not made yet");
    openApp(`/texts/${NEWER}/changes`);
    await shows("Choose on the page of the text what to compare it with.");
  });
});
