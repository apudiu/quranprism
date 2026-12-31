// The questions about a text, against a stand-in API that keeps the answers.
import type { FindingDetails, TextFindingView } from "@qp/api-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  at,
  buttons,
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
import { fakeBrowser, signedInAs, until, type FakeAPI } from "~/lib/testing";
import { MAY_ALL, aWorld, anEdition, serve, type World } from "~/lib/testing-catalog";
import {
  ARABIC_OF,
  TEXT,
  aFinding,
  aSegment,
  aText,
  aTextWorld,
  received,
  refusal,
  serveQuran,
  serveText,
  type Sent,
  type TextWorld,
} from "~/lib/testing-texts";

import { nameOfPlace, passagesOf } from "./questions";
import { commonChoices, spread } from "./TogetherPage";

const BASE = `/texts/${TEXT}/questions`;
let api: FakeAPI;
let world: World;
let own: TextWorld;
let sent: Sent[];

type Place = NonNullable<FindingDetails["places"]>[number];
const place = (over: Partial<Place>): Place => ({
  in: "text",
  at: 0,
  sign: "",
  why: "number_without_note",
  choices: ["note", "added"],
  ...over,
});
const reading = (
  ayah: number,
  raw: string,
  places: Place[],
  notes = "",
  over: Partial<TextFindingView> = {},
): TextFindingView =>
  aFinding(
    "reading",
    { answers: ["read"], texts: [received(ayah, raw, notes)], places },
    { pattern: [...new Set(places.map((one) => one.why))].toSorted().join(" "), ...over },
  );
const without = (...rights: string[]): string[] => MAY_ALL.filter((one) => !rights.includes(one));

/** Opens a page with these questions. */
function open(findings: TextFindingView[], path = `${BASE}/one`): void {
  own.findings = findings;
  world.texts = [aText({ state: "checking", passed_at: null, segment_count: 0 })];
  serveText(api, world, TEXT, own, sent);
  openApp(path);
}
/** What was sent, and to where. */
const answers = (): Sent[] => sent.filter((one) => one.route.endsWith("/answer"));
const answerTo = (one: TextFindingView): string => `POST /v1/admin/text-findings/${one.id}/answer`;

/** The text as somebody reads it, without the names that we put into it. */
function rawOf(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  for (const tag of copy.querySelectorAll("[data-tag]")) tag.remove();
  return copy.textContent;
}
const raws = (): string[] => [...main().querySelectorAll("[data-raw]")].map(rawOf);
const marks = (): string[] => [...main().querySelectorAll("mark")].map(rawOf);
const tags = (): string[] =>
  [...main().querySelectorAll("[data-tag]")].map((tag) => tag.textContent);

/** Chooses an answer of a group of radio buttons, by their words. */
async function choose(group: string, answer: string): Promise<void> {
  const input = await until(() => {
    const field = [...main().querySelectorAll("fieldset")].find(
      (one) => one.querySelector("legend")?.textContent === group,
    );
    const names = [...main().querySelectorAll("legend")].map((one) => one.textContent);
    expect(field, `"${group}" among ${names.join(" | ")}`).toBeDefined();
    const label = [...field!.querySelectorAll("label")].find((one) =>
      one.textContent.startsWith(answer),
    );
    expect(label, `"${answer}" in ${field!.textContent}`).toBeDefined();
    return label!.querySelector("input")!;
  });
  input.click();
  await settle();
}
const chosen = (): number => main().querySelectorAll("input[type=radio]:checked").length;

beforeEach(() => {
  api = fakeBrowser();
  api.permissions.ann = MAY_ALL;
  signedInAs("ann");
  world = aWorld();
  own = aTextWorld({ made: false });
  sent = [];
  serve(api, world);
  serveQuran(api);
});
afterEach(closeApp);

describe("what is shown of a question", () => {
  it("marks each place at its very letter, also behind rare signs", async () => {
    const raw = "𠮷野 zumi [1] fe [2]";
    open([
      reading(
        2,
        raw,
        [
          place({
            in: "notes",
            at: 0,
            sign: "[3]",
            why: "note_without_sign",
            choices: ["as_it_is"],
          }),
          place({ at: 8, sign: "[1]" }),
          place({ at: 15, sign: "[2]" }),
        ],
        "[3] Gosume 𠀀.",
      ),
    ]);
    await shows("What is each of the marked places?");
    await until(() => expect(marks()).toEqual(["[1]", "[2]", "[3]"]));
    expect(raws()).toEqual([raw, "[3] Gosume 𠀀."]);
    // Each by the name that its question has below.
    expect(tags()).toEqual(["Place B", "Place C", "Place A"]);
    expect([...main().querySelectorAll("legend")].map((one) => one.textContent)).toEqual([
      "Place A: a note, but nothing in the text leads to it",
      "Place B: a number in brackets, but no note has this number",
      "Place C: a number in brackets, but no note has this number",
    ]);
  });

  it("shows the Arabic of its Ayah whole, in its own language and direction", async () => {
    open([reading(3, "Balo [1]", [place({ at: 5, sign: "[1]" })])]);
    const arabic = await until(() => {
      const found = main().querySelector("[data-text] .verse");
      expect(found).not.toBeNull();
      return found!;
    });
    expect(arabic.textContent).toBe(ARABIC_OF(1, 3));
    expect(arabic.getAttribute("lang")).toBe("ar");
    expect(arabic.getAttribute("dir")).toBe("rtl");
    expect(arabic.className).not.toMatch(/truncate|line-clamp/);
  });

  it.each([
    ["ur", "rtl", "بالو [۱] زومي"],
    ["zh-Hans", "ltr", "巴洛[1]祖米"],
    ["fr", "ltr", "<script>alert(1)</script> [1] &amp; <b>x</b>"],
  ])("gives a text in %s its language and the direction %s", async (language, dir, raw) => {
    world.editions = [anEdition({ language })];
    const sign = /\[.\]/.exec(raw)![0];
    open([reading(1, raw, [place({ at: Array.from(raw.split(sign)[0]!).length, sign })])]);
    await until(() => expect(marks()).toEqual([sign]));
    await until(() => {
      const shown = main().querySelector("[data-raw]")!;
      expect(shown.getAttribute("lang")).toBe(language);
      expect(shown.getAttribute("dir")).toBe(dir);
    });
    expect(raws()[0]).toBe(raw);
    expect(main().querySelector("[data-raw] b, [data-raw] script")).toBeNull();
  });

  it("changes no letter: blanks, line ends and other forms of Unicode stay", async () => {
    const raw = "  Ba\u0301lo\u00a0 zumi\r\n [1]\tfe\u200b ";
    open([reading(1, raw, [place({ at: Array.from(raw).indexOf("["), sign: "[1]" })])]);
    await until(() => expect(marks()).toEqual(["[1]"]));
    expect(raws()[0]).toBe(raw);
    expect(main().querySelector("[data-raw]")!.className).toContain("whitespace-pre-wrap");
  });

  it("names the characters that nobody sees, where they are asked about", async () => {
    open([
      aFinding(
        "characters",
        { texts: [received(4, "Ba\u200blo zumi\ufffd", "x\u200b")], signs: ["U+200B", "U+FFFD"] },
        { pattern: "U+200B U+FFFD" },
      ),
    ]);
    await until(() => expect(marks()).toEqual(["\u200b", "\ufffd", "\u200b"]));
    expect(tags()).toEqual(["zero-width blank", "broken character", "zero-width blank"]);
    expect(text()).toContain("zero-width blank: 2 here");
    expect(raws()).toEqual(["Ba\u200blo zumi\ufffd", "x\u200b"]);
  });

  it("answers nothing when a place is not where the API says", async () => {
    open([reading(1, "Balo [1]", [place({ at: 4, sign: "[1]" })])]);
    await shows("A place of this question cannot be found in the text");
    expect(marks()).toEqual([]);
    expect(find("Save the answer", main())).toBeUndefined();
  });

  it("shows the Ayahs around it, and all of a stretch", async () => {
    own.segments = [1, 2, 3, 4, 5, 6, 7].map((n) => aSegment(n, `Balo ${n}`, { runs: [] }));
    open([reading(4, "Balo 4", [place({ at: 5, sign: "4", why: "number_at_word" })])]);
    const beside = () =>
      [...main().querySelectorAll("[data-beside]")].map((one) => one.getAttribute("data-beside"));
    await until(() => expect(beside()).toEqual(["1:2", "1:3", "1:5", "1:6"]));
    open([
      aFinding(
        "shifted",
        { offset: 1, texts: [received(2, "Balo 2"), received(3, "Balo 3")] },
        { ayah_to: 6 },
      ),
    ]);
    await shows("From here on, 5 texts seem to stand at the wrong Ayahs");
    await until(() => expect(beside()).toEqual(["1:1", "1:4", "1:5", "1:6", "1:7"]));
    expect(text()).toContain("They fit the Arabic of the next Ayah better");
  });

  it("says that the publisher has other numbers, where a table was needed", async () => {
    open([reading(1, "Balo [1]", [place({ at: 5, sign: "[1]" })])]);
    world.texts[0]!.has_mapping = true;
    await shows("its page can have another number for the same Ayah");
  });
});

describe("answering", () => {
  const two = (): TextFindingView[] => [
    reading(1, "Balo [1] fe", [place({ at: 5, sign: "[1]" })]),
    reading(2, "Zumi [1]", [place({ at: 5, sign: "[1]" })]),
  ];
  const PLACE = "Place A: a number in brackets, but no note has this number";
  const URL = `${BASE}/one?kind=reading&pattern=number_without_note&at=0`;

  it("suggests nothing: no answer is chosen, and no reason is written", async () => {
    open(two(), URL);
    await shows(PLACE);
    expect(chosen()).toBe(0);
    expect(main().querySelector("textarea")!.value).toBe("");
    await press("Save the answer");
    await settle();
    expect(sent).toEqual([]);
  });

  it("wants a reason", async () => {
    open(two(), URL);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "   ");
    await press("Save the answer");
    await settle();
    expect(sent).toEqual([]);
  });

  it("sends each answer to its own question, and begins the next one empty", async () => {
    const all = two();
    open(all, URL);
    await choose(PLACE, "Words that the translator added");
    await fill("Reason", "Page 3 of the preface.");
    await press("Save the answer");
    await at(`${BASE}/one?kind=reading&pattern=number_without_note&at=1`);
    await shows("2 of 2");
    await until(() => expect(marks()).toHaveLength(1));
    await until(() => expect(raws()[0]).toBe("Zumi [1]"));
    expect(answers()).toEqual([
      {
        route: answerTo(all[0]!),
        body: { answer: "read", choices: ["added"], reason: "Page 3 of the preface." },
      },
    ]);
    // Nobody gets to the end by pressing Enter.
    expect(chosen()).toBe(0);
    expect(main().querySelector("textarea")!.value).toBe("");
    expect(document.activeElement?.textContent).toBe("Numbers, signs and brackets");
    await press("Save the answer");
    await settle();
    expect(answers()).toHaveLength(1);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "As in the book.");
    await press("Save the answer");
    await at(BASE);
    await shows("0 of 2 are open");
    expect(answers()[1]).toEqual({
      route: answerTo(all[1]!),
      body: { answer: "read", choices: ["note"], reason: "As in the book." },
    });
  });

  it("goes on with another kind when all that are alike are answered", async () => {
    const all = [...two().slice(0, 1), aFinding("length", { texts: [received(3, "Ba")] })];
    open(all, URL);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "The book.");
    await press("Save the answer");
    await at(`${BASE}/one?kind=length&finding=${all[1]!.id}`);
    await shows("Far too short or too long");
    expect(main().querySelector("textarea")!.value).toBe("");
  });

  it("sends the answers in the order of the places", async () => {
    const one = reading(
      1,
      "Balo [1] fe (2)",
      [
        place({
          in: "notes",
          at: 0,
          sign: "1.",
          why: "note_bare_number",
          choices: ["note", "text"],
        }),
        place({ at: 5, sign: "[1]" }),
        place({ at: 12, sign: "(2)", choices: ["note", "added", "text"] }),
      ],
      "1. Gosume",
    );
    open([one]);
    await choose("Place C: a number in brackets, but no note has this number", "Words of the");
    await choose(
      "Place B: a number in brackets, but no note has this number",
      "The sign of a note",
    );
    await choose(
      "Place A: in the notes: a number without brackets at the start of a line",
      "A new note begins here",
    );
    await fill("Reason", "The book.");
    await press("Save the answer");
    await until(() => expect(answers()).toHaveLength(1));
    expect(answers()[0]!.body).toEqual({
      answer: "read",
      choices: ["note", "note", "text"],
      reason: "The book.",
    });
  });

  it("offers only what the API allows, and says what a listener gets", async () => {
    open([
      reading(1, "Balo ]", [
        place({ at: 5, sign: "]", why: "closing_bracket", choices: ["added", "text"] }),
      ]),
    ]);
    await shows("a closing bracket that was never opened");
    const labels = [...main().querySelectorAll("fieldset label")].map((one) => one.textContent);
    expect(labels).toHaveLength(2);
    expect(labels[0]).toContain("Some narrators read them aloud, others leave them out.");
    expect(labels[0]).toContain("up to this bracket counts as added");
    expect(labels[1]).toContain("hear it read aloud");
  });

  it("takes no answer for what is wrong, but leads to refusing it", async () => {
    open([aFinding("length", { texts: [received(1, "Ba")] })]);
    await choose("Answer", "No, something is wrong with it");
    await shows("Nothing can be corrected here. Refuse the text");
    await fill("Reason", "Half of it is lost.");
    await press("Save the answer");
    await shows("This is not saved as an answer");
    expect(sent).toEqual([]);
    await choose("Answer", "Yes, it is whole");
    await press("Save the answer");
    await until(() =>
      expect(answers()[0]?.body).toEqual({ answer: "accept", reason: "Half of it is lost." }),
    );
  });

  it("asks once about the round brackets, and says what was answered before without choosing it", async () => {
    open([
      aFinding(
        "round_brackets",
        {
          answers: ["added", "text"],
          count: 812,
          earlier: "added",
          texts: [received(1, "Balo (fe) zumi (1)")],
        },
        { surah: null, ayah_from: null, ayah_to: null },
      ),
    ]);
    await shows("This question covers 812 Ayahs");
    await until(() => expect(marks()).toEqual(["(fe)"]));
    expect(text()).toContain("this was answered: The translator’s own additions");
    expect(chosen()).toBe(0);
    await choose("Answer", "Part of the translation");
    await fill("Reason", "The preface.");
    await press("Save the answer");
    await until(() =>
      expect(answers()[0]?.body).toEqual({ answer: "text", reason: "The preface." }),
    );
  });

  it("shows what the API finds wrong with an answer, and keeps it", async () => {
    const [one] = two();
    open([one!]);
    await shows(PLACE);
    api.routes[answerTo(one!)] = () =>
      refusal("answer_does_not_fit", 422, [
        { location: "answer", message: "1:1 needs 1 choices and has 0" },
      ]);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "The book.");
    await press("Save the answer");
    await shows("This answer does not fit the text: 1:1 needs 1 choices and has 0");
    expect(chosen()).toBe(1);
    expect(main().querySelector("textarea")!.value).toBe("The book.");
  });

  it("does not write over the answer that somebody else gave meanwhile", async () => {
    const [one] = two();
    open([one!]);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "The book.");
    Object.assign(one!, {
      answer: { answer: "read", choices: ["added"] },
      reason: "I called them.",
      answered_at: "2026-12-01T00:00:00Z",
      answered_by_name: "Bea",
    });
    await press("Save the answer");
    await shows("Somebody else answered this question while you were at it");
    expect(sent).toEqual([]);
    await shows("I called them.");
    // Whoever has seen it can still say otherwise.
    expect(chosen()).toBe(1);
    await press("Save the answer");
    await until(() => expect(answers()).toHaveLength(1));
    expect(answers()[0]!.body).toMatchObject({ choices: ["note"] });
  });

  it("does not save when it cannot look again", async () => {
    const [one] = two();
    open([one!]);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "The book.");
    api.fail(`GET /v1/admin/text-versions/${TEXT}/findings`, 403, { code: "forbidden" });
    await press("Save the answer");
    await shows("The question could not be read again before saving");
    expect(sent).toEqual([]);
  });

  it("can be changed until the end, and shows what was answered first", async () => {
    const [one] = two();
    Object.assign(one!, {
      answer: { answer: "read", choices: ["added"] },
      reason: "Page 3.",
      answered_at: "2026-12-01T00:00:00Z",
      answered_by_name: "Bea",
    });
    open([one!]);
    await shows("Place A: Words that the translator added");
    expect(text()).toContain("“Page 3.”");
    expect(text()).toContain("by Bea");
    expect(main().querySelector("form")).toBeNull();
    await press("Change the answer");
    await shows(PLACE);
    expect(chosen()).toBe(0);
    await press("Keep the answer");
    expect(main().querySelector("form")).toBeNull();
    // Over.
    world.texts[0]!.state = "building";
    openApp(`${BASE}/one`);
    await shows("No answer can be changed any more");
    expect(find("Change the answer", main())).toBeUndefined();
  });

  it("lets whoever may only look see the question, without a form", async () => {
    api.permissions.ann = without("edition:import_text");
    open(two(), URL);
    await until(() => expect(marks()).toEqual(["[1]"]));
    expect(main().querySelector("form")).toBeNull();
    expect(buttons(main())).toContain("Next");
  });

  it("finds a question by its id, as the history links to it", async () => {
    const all = Array.from({ length: 250 }, (_, n) =>
      reading((n % 7) + 1, `Balo${n} [1]`, [place({ at: `Balo${n} `.length, sign: "[1]" })]),
    );
    open(all, `${BASE}/one?kind=reading&surah=1&finding=${all[230]!.id}`);
    await until(() => expect(raws()[0]).toBe("Balo230 [1]"));
    expect(text()).toContain("231 of 250");
    const done = {
      answered_at: "2026-12-01T00:00:00Z",
      answer: { answer: "read", choices: ["note"] },
    };
    for (const one of all.slice(231)) Object.assign(one, done);
    for (const one of all.slice(0, 120)) Object.assign(one, done);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "The book.");
    await press("Save the answer");
    // Behind it all are answered: from the start again.
    await at(`${BASE}/one?kind=reading&pattern=number_without_note&at=120`);
    expect(answers().map((one) => one.route)).toEqual([answerTo(all[230]!)]);
  });
});

describe("what is said before an answer is saved", () => {
  const labelOf = (group: number, value: string): string =>
    main()
      .querySelectorAll("fieldset")
      [group]!.querySelector(`input[value=${value}]`)!
      .closest("label")!.textContent;

  it("says that a note opens only where there is one", async () => {
    const note = (sign: string, notes: string, places: Place[] = []) =>
      reading(
        1,
        `Balo ${sign} fe`,
        [place({ at: 5, sign, why: "number_twice" }), ...places],
        notes,
      );
    open([note("[1]", "[1] Gosume")]);
    await shows("Listeners can open its note there.");
    open([note("*", "")]);
    await shows("This Ayah has no note for it: listeners see the sign, and it opens nothing.");
    expect(text()).not.toContain("can open");
    open([note("[2]", "[1] Gosume")]);
    await shows("This Ayah has no note for it");
    const bare = place({ in: "notes", at: 0, sign: "1.", why: "note_bare_number" });
    open([note("[1]", "1. Gosume", [bare])]);
    await shows("only if you also say in the notes that a new note begins with it");
  });

  it("names where added words end, and shows them before they are saved", async () => {
    open([
      reading(1, "𠮷 zu [ba lo[1] re (do) fe", [
        place({ at: 5, sign: "[", why: "open_bracket", choices: ["added", "text"] }),
        place({ at: 11, sign: "[1]" }),
      ]),
    ]);
    await shows("up to the next one, “(”, counts as added. The sign of a note");
    expect(main().querySelector("[data-added]")).toBeNull();
    await choose("Place A: a bracket that is never closed", "Words that the translator added");
    const shown = main().querySelector("[data-added]")!;
    expect(rawOf(shown.querySelector("[data-raw]")!)).toBe("𠮷 zu [ba lo[1] re (do) fe");
    expect([...shown.querySelectorAll("mark")].map(rawOf)).toEqual(["[ba lo[1] re "]);
    await choose("Place A: a bracket that is never closed", "Words of the translation");
    expect(main().querySelector("[data-added]")).toBeNull();
  });

  it("names the end of the text where no bracket follows", async () => {
    open([
      reading(1, "zu [ba lo", [
        place({ at: 3, sign: "[", why: "open_bracket", choices: ["added", "text"] }),
      ]),
    ]);
    await shows("Everything from this bracket to the end of the text counts as added.");
    expect(text()).not.toContain("do not end it");
  });

  it("speaks of no note before the first line of the notes", async () => {
    const notes = (at: number) =>
      place({ in: "notes", at, sign: "1.", why: "note_bare_number", choices: ["note", "text"] });
    open([reading(1, "Balo", [notes(0), notes(8)], "1. Gosu\n1. fe")]);
    await until(() => expect(main().querySelectorAll("fieldset")).toHaveLength(2));
    expect(labelOf(0, "text")).toContain("No note begins with it");
    expect(labelOf(1, "text")).toContain("It belongs to the note before it");
  });

  it("counts the Ayahs that a question covers", async () => {
    const round = (count: number) =>
      aFinding(
        "round_brackets",
        { answers: ["added", "text"], count, texts: [received(1, "Balo (fe)")] },
        { surah: null, ayah_from: null, ayah_to: null },
      );
    open([round(1)]);
    await shows("This question covers 1 Ayah.");
    expect(text()).not.toContain("Some of them are shown");
    open([round(2)]);
    await shows("This question covers 2 Ayahs. Some of them are shown.");
  });
});

describe("a pattern that is longer than the API takes", () => {
  const LONG = `<a href="${"x".repeat(420)}">`;
  const tags = (ayah: number, pattern: string) =>
    aFinding("markup", { texts: [received(ayah, `Balo${ayah} <b>`)], signs: ["<b>"] }, { pattern });

  it("is found among all of its kind, and answered", async () => {
    const all = [tags(1, "<b>"), tags(2, LONG), tags(3, "<b>"), tags(4, LONG)];
    open(all, `${BASE}?kind=markup`);
    await until(() => expect(rows().some((row) => row.startsWith("1:2"))).toBe(true));
    const [kinds] = main().querySelectorAll("table, [role=table]");
    // The list of all of the kind: the API cannot be asked for these alone.
    expect([...kinds!.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      `${BASE}/one?kind=markup&pattern=%3Cb%3E&at=0`,
      `${BASE}?kind=markup`,
    ]);
    await press("1:2");
    await until(() => expect(raws()[0]).toBe("Balo2 <b>"));
    expect(text()).toContain("2 of 4");
    await choose("Answer", "Yes, the signs belong there");
    await fill("Reason", "The book.");
    await press("Save the answer");
    await until(() => expect(answers().map((one) => one.route)).toEqual([answerTo(all[1]!)]));
    await at(`${BASE}/one?kind=markup&at=2`);
    await until(() => expect(raws()[0]).toBe("Balo3 <b>"));
    await press("Next");
    await until(() => expect(raws()[0]).toBe("Balo4 <b>"));
    expect(text()).toContain("4 of 4");
  });

  it("is not offered to be answered together, also not by an address without a pattern", async () => {
    open([tags(2, LONG), tags(4, LONG)], BASE);
    await shows("2 of 2 are open");
    await until(() => expect(rows().length).toBeGreaterThan(2));
    expect(find("Answer 2 together", main())).toBeUndefined();
    openApp(
      `${BASE}/together?${new URLSearchParams({ kind: "markup", pattern: LONG }).toString()}`,
    );
    await shows("answered one by one");
  });
});

describe("while somebody types", () => {
  const PLACE = "Place A: a number in brackets, but no note has this number";
  const two = (): TextFindingView[] =>
    [1, 2].map((n) => reading(n, `Balo${n} [1]`, [place({ at: 6, sign: "[1]" })]));
  const URL = `${BASE}/one?kind=reading&pattern=number_without_note&at=0`;

  it("keeps what was typed when the right is taken away, and says that nothing can be saved", async () => {
    const all = two();
    open(all, URL);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "The book, page 7.");
    api.permissions.ann = without("edition:import_text");
    api.routes[answerTo(all[0]!)] = () => refusal("insufficient_permissions", 403);
    await press("Save the answer");
    await shows("You may not answer questions any more, so this cannot be saved.");
    expect(main().querySelector("textarea")!.value).toBe("The book, page 7.");
    expect(chosen()).toBe(1);
    expect(find("Save the answer", main())).toBeUndefined();
  });

  it("answers nothing when another question stands at this place by now", async () => {
    const all = two();
    open(all, URL);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "The book.");
    own.findings = [all[1]!];
    await press("Save the answer");
    await until(() => expect(raws()[0]).toBe("Balo2 [1]"));
    expect(answers()).toEqual([]);
    expect(chosen()).toBe(0);
  });

  it("leaves whoever went elsewhere where they are", async () => {
    const all = [...two(), reading(3, "Balo3 [1]", [place({ at: 6, sign: "[1]" })])];
    open(all, URL);
    await choose(PLACE, "The sign of a note");
    await fill("Reason", "The book.");
    const list = api.routes[`GET /v1/admin/text-versions/${TEXT}/findings`]!;
    let release: () => void = () => undefined;
    const waits = new Promise<void>((resolve) => (release = resolve));
    api.routes[`GET /v1/admin/text-versions/${TEXT}/findings`] = async (req) => {
      // Only the search for the next open one reads the whole group.
      if (answers().length > 0 && new URLSearchParams(req.url.split("?")[1]).get("limit") !== "1") {
        await waits;
      }
      return list(req);
    };
    await press("Save the answer");
    await until(() => expect(answers()).toHaveLength(1));
    window.history.pushState(null, "", `${BASE}/one?kind=reading&pattern=number_without_note&at=2`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await until(() => expect(raws()[0]).toBe("Balo3 [1]"));
    release();
    await settle(300);
    expect(raws()[0]).toBe("Balo3 [1]");
  });
});

describe("Ayahs with the same text (TRA-12)", () => {
  it("joins two without asking whose text counts when they are the same", async () => {
    open([
      aFinding("joined", {
        answers: ["joined", "separate"],
        why: ["same_words"],
        texts: [received(3, "Balo."), received(4, "Balo.")],
      }),
    ]);
    await shows("They are the same to the last letter.");
    await choose("Answer", "The translator joined Ayahs");
    expect(text()).not.toContain("Which text shall listeners get");
    await fill("Reason", "The book.");
    await press("Save the answer");
    await until(() =>
      expect(answers()[0]?.body).toEqual({
        answer: "joined",
        passages: [{ ayah_from: 3, ayah_to: 4 }],
        reason: "The book.",
      }),
    );
  });

  it("asks which belong together, and whose text counts where a letter differs", async () => {
    open([
      aFinding("joined", {
        answers: ["joined", "separate"],
        why: ["contained"],
        texts: [
          received(1, "Balo."),
          received(2, "Balo. "),
          received(3, "Zumi."),
          received(4, "*"),
        ],
      }),
    ]);
    await choose("Answer", "The translator joined Ayahs");
    await choose("1:1 and 1:2", "Belong together");
    await choose("1:2 and 1:3", "Stand by themselves");
    await choose("1:3 and 1:4", "Belong together");
    await choose("Which text shall listeners get for 1:1-2?", "The text at 1:2");
    // What has only a sign has no text to give.
    const third = [...main().querySelectorAll("fieldset")].at(-1)!;
    expect(third.textContent).toContain("Which text shall listeners get for 1:3-4?");
    expect(third.querySelectorAll("input")).toHaveLength(1);
    await choose("Which text shall listeners get for 1:3-4?", "The text at 1:3");
    await fill("Reason", "The book.");
    await press("Save the answer");
    await until(() =>
      expect(answers()[0]?.body).toEqual({
        answer: "joined",
        passages: [
          { ayah_from: 1, ayah_to: 2, text_of: 2 },
          { ayah_from: 3, ayah_to: 4, text_of: 3 },
        ],
        reason: "The book.",
      }),
    );
  });

  it("offers no text of its own for an Ayah that has only a sign", async () => {
    open([
      aFinding("joined", {
        answers: ["joined"],
        why: ["sign", "sign_with_notes"],
        texts: [received(1, "Balo."), received(2, "*", "[1] Zumi")],
      }),
    ]);
    await shows("these notes are in no passage and nobody sees them");
    expect(text()).not.toContain("Each Ayah has this text by itself");
  });

  it("makes passages of neighbours", () => {
    const texts = [1, 2, 3, 4, 5].map((n) => received(n, "x"));
    const joined = (...links: boolean[]) =>
      passagesOf(texts, links, () => undefined).map((one) => [one.ayah_from, one.ayah_to]);
    expect(joined(true, true, false, true)).toEqual([
      [1, 3],
      [4, 5],
    ]);
    expect(joined(false, false, false, false)).toEqual([]);
    // The last one can cover several Ayahs by itself.
    const wide = [received(1, "x"), { ...received(2, "x"), ayah_to: 4 }];
    expect(passagesOf(wide, [true], () => undefined)).toEqual([{ ayah_from: 1, ayah_to: 4 }]);
  });
});

describe("dividing a text by hand", () => {
  const RAW = "𠮷 Balo [fe]\r\n zumi (1)";
  const one = (): TextFindingView =>
    reading(
      1,
      RAW,
      [
        place({ in: "notes", at: 0, sign: "(1)", why: "note_twice", choices: ["note", "text"] }),
        place({ at: 19, sign: "(1)" }),
      ],
      "(1) Gosume",
    );
  /** Chooses a part of the text, as the field counts it: one letter for a line end. */
  async function mark(part: string, as: string): Promise<void> {
    const box = [...main().querySelectorAll("textarea")].find((el) => el.readOnly)!;
    const from = box.value.indexOf(part);
    expect(from).toBeGreaterThanOrEqual(0);
    box.focus();
    box.setSelectionRange(from, from + part.length);
    await press(as);
  }
  const HAND = "None of this is right: divide the text by hand";

  it("sends pieces that are the text to the last letter, and still asks about the notes", async () => {
    open([one()]);
    await press(HAND);
    expect([...main().querySelectorAll("legend")]).toHaveLength(1);
    await shows("are read aloud: [");
    await mark("[fe]", "Added words");
    await mark("(1)", "Sign of a note");
    await until(() => expect(text()).not.toContain("These still count as words"));
    await choose("Place A: in the notes: a number that comes a second time, or too early", "A new");
    await fill("Reason", "The book.");
    await press("Save the answer");
    await until(() => expect(answers()).toHaveLength(1));
    const { runs, choices } = answers()[0]!.body as {
      runs: { k: string; s: string }[];
      choices: string[];
    };
    expect(choices).toEqual(["note"]);
    expect(runs.map((run) => run.s).join("")).toBe(RAW);
    expect(runs).toEqual([
      { k: "text", s: "𠮷 Balo " },
      { k: "added", s: "[fe]" },
      { k: "text", s: "\r\n zumi " },
      { k: "note", s: "(1)" },
    ]);
  });

  it("wants a part to be chosen first, and cannot be typed into", async () => {
    open([one()]);
    await press(HAND);
    await press("Added words");
    await shows("Choose a part of the text first.");
    expect([...main().querySelectorAll("textarea")][0]!.readOnly).toBe(true);
    await press("Back to the choices");
    expect(main().querySelectorAll("legend")).toHaveLength(2);
  });
});

describe("the list of the questions", () => {
  it("counts them by kind, with the way to each", async () => {
    const all = [
      reading(1, "Balo [1]", [place({ at: 5, sign: "[1]" })]),
      reading(2, "Balo [1]", [place({ at: 5, sign: "[1]" })]),
      reading(3, "Balo 9", [
        place({ at: 5, sign: "9", why: "other_number", choices: ["label", "text"] }),
      ]),
      reading(4, "Balo 9", [
        place({ at: 5, sign: "9", why: "other_number", choices: ["label", "text"] }),
      ]),
    ];
    open(all, BASE);
    await shows("4 of 4 are open");
    await until(() => expect(main().querySelectorAll("table, [role=table]").length).toBe(2));
    const [kinds] = main().querySelectorAll("table, [role=table]");
    await until(() => expect(kinds!.querySelectorAll("a")).toHaveLength(2));
    expect(kinds!.querySelector("a")!.getAttribute("href")).toBe(
      `${BASE}/one?kind=reading&pattern=number_without_note&at=0`,
    );
    // A number of another Ayah is never answered with others (S80).
    expect(kinds!.querySelectorAll("button")).toHaveLength(1);
    expect(find("End the questions", main())).toBeUndefined();
  });

  it("shows the new answer after one was changed", async () => {
    const one = aFinding("round_brackets", {
      answers: ["added", "text"],
      count: 1,
      texts: [received(1, "Balo (fe)")],
    });
    Object.assign(one, { answered_at: "2026-12-01T00:00:00Z", answer: { answer: "added" } });
    open([one], BASE);
    await shows("The translator’s own additions");
    await press("1:1");
    await press("Change the answer");
    await choose("Answer", "Part of the translation");
    await fill("Reason", "The preface.");
    await press("Save the answer");
    await at(BASE);
    // The page has the old one in memory, and puts it right.
    await shows("Part of the translation");
    expect(text()).not.toContain("The translator’s own additions");
  });

  it("ends them only when all are answered, and says that this is final", async () => {
    const one = reading(1, "Balo [1]", [place({ at: 5, sign: "[1]" })], "", {
      answered_at: "2026-12-01T00:00:00Z",
      answer: { answer: "read", choices: ["note"] },
    });
    open([one], BASE);
    await shows("As long as you do not end them, answers can be changed");
    await press("End the questions");
    await dialogShows("End the questions?");
    expect(text()).toContain("no answer can be changed any more, by anybody");
    expect(sent).toEqual([]);
    await press("End the questions");
    await noDialog();
    await at(`/texts/${TEXT}`);
    expect(sent.map((each) => each.route)).toEqual([
      `POST /v1/admin/text-versions/${TEXT}/complete`,
    ]);
  });
});

describe("answering many together (S80)", () => {
  const alike = (count: number): TextFindingView[] =>
    Array.from({ length: count }, (_, n) =>
      reading((n % 7) + 1, `Balo${n} [1]`, [place({ at: `Balo${n} `.length, sign: "[1]" })]),
    );
  const URL = `${BASE}/together?kind=reading&pattern=number_without_note`;
  const BULK = `POST /v1/admin/text-versions/${TEXT}/answers`;
  const looks = async (): Promise<void> => {
    for (const box of main().querySelectorAll<HTMLInputElement>("input[type=checkbox]"))
      box.click();
    await settle();
  };

  it("wants examples from all over the file to be looked at, and their number typed", async () => {
    open(alike(40), URL);
    await until(() => expect(raws()).toHaveLength(5));
    expect(raws()[0]).toBe("Balo0 [1]");
    expect(raws()[4]).toBe("Balo39 [1]");
    expect(main().querySelectorAll("input[type=checkbox]:checked")).toHaveLength(0);
    expect(chosen()).toBe(0);
    await choose(
      "What are the marked places? One answer for all of them.",
      "Words that the translator added",
    );
    await fill("Reason", "The preface.");
    await fill("How many questions do you answer with this?", "40");
    await press("Answer all of them");
    await settle();
    expect(sent, "without having looked").toEqual([]);
    await looks();
    await fill("How many questions do you answer with this?", "4");
    await press("Answer all of them");
    await shows("That is not the number of open questions.");
    expect(sent).toEqual([]);
    await fill("How many questions do you answer with this?", "40");
    await press("Answer all of them");
    await at(BASE);
    expect(sent).toEqual([
      {
        route: BULK,
        body: {
          kind: "reading",
          pattern: "number_without_note",
          count: 40,
          choice: "added",
          reason: "The preface.",
        },
      },
    ]);
  });

  it("does nothing when there are others by now, and begins again with these", async () => {
    const all = alike(3);
    open(all, URL);
    await until(() => expect(raws()).toHaveLength(3));
    // Somebody else has answered the first one meanwhile.
    Object.assign(all[0]!, {
      answered_at: "2026-12-01T00:00:00Z",
      answer: { answer: "read", choices: ["note"] },
    });
    api.routes[BULK] = () => refusal("findings_changed");
    await looks();
    await choose("What are the marked places? One answer for all of them.", "The sign of a note");
    await fill("Reason", "The preface.");
    await fill("How many questions do you answer with this?", "3");
    await press("Answer all of them");
    await until(() => expect(raws()).toEqual(["Balo1 [1]", "Balo2 [1]"]));
    await shows("There are not as many open questions as before");
    expect(text()).toContain("2 open questions ask the same");
    expect(main().querySelectorAll("input:checked")).toHaveLength(0);
  });

  it("is never offered for a printed number of another Ayah, also not by its address", async () => {
    open(alike(3), `${BASE}/together?kind=reading&pattern=number_at_word+other_number`);
    await shows("answered one by one");
    expect(main().querySelector("form")).toBeNull();
    openApp(`${BASE}/together?kind=copy`);
    await shows("answered one by one");
  });

  it("offers only what every example allows", () => {
    const one = reading(1, "x", [place({ choices: ["note", "added", "text"] })]);
    const other = reading(2, "x", [
      place({ choices: ["note", "text"] }),
      place({ choices: ["as_it_is"] }),
    ]);
    expect(commonChoices([one, other])).toEqual(["text", "note"]);
    expect(commonChoices([one, reading(3, "x", [place({ choices: ["added", "label"] })])])).toEqual(
      ["added"],
    );
  });

  it("takes the examples from the first to the last", () => {
    expect(spread(4000, 5)).toEqual([0, 1000, 2000, 2999, 3999]);
    expect(spread(3, 5)).toEqual([0, 1, 2]);
    expect(spread(1, 5)).toEqual([0]);
    expect(spread(0, 5)).toEqual([]);
  });
});

it("calls places by letters, however many there are", () => {
  expect([0, 25, 26, 199].map(nameOfPlace)).toEqual(["A", "Z", "AA", "GR"]);
});
