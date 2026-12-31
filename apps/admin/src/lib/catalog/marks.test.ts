import { describe, expect, it } from "vitest";

import {
  cutAt,
  markRun,
  placeInText,
  rangeOf,
  rangesOf,
  roundBrackets,
  signText,
  unseenIn,
  type Run,
} from "./marks";

const joined = (parts: readonly { text: string }[]): string => parts.map((p) => p.text).join("");
/** The part that is marked. */
const marked = (text: string, place: { at: number; sign: string }): string | undefined => {
  const range = rangeOf(text, place);
  return range && joined(cutAt(text, [range]).filter((piece) => piece.of.length > 0));
};

describe("where a place is", () => {
  // Rare signs of Chinese and emoji are two units in JavaScript, and one character for the API.
  const RARE = "𠮷野[1]𠀀";
  it.each([
    ["Balo zumi [1] fe", 10, "[1]"],
    [RARE, 2, "[1]"],
    ["بالو زومي [۱] في", 10, "[۱]"],
    ["🌙🌙*", 2, "*"],
    // A letter and its mark are two characters here as well, and nobody makes one of them.
    ["e\u0301 [2]", 3, "[2]"],
    ["\ufeffBalo 3", 6, "3"],
  ])("marks in %j at %i exactly %j", (text, at, sign) => {
    expect(marked(text, { at, sign })).toBe(sign);
  });

  it("marks nothing when something else stands there", () => {
    expect(rangeOf(RARE, { at: 3, sign: "[1]" })).toBeUndefined();
    expect(rangeOf("Balo [1]", { at: 4, sign: "[1]" })).toBeUndefined();
    expect(rangeOf("Balo", { at: 9, sign: "" })).toBeUndefined();
    expect(rangeOf("Balo", { at: -1, sign: "o" })).toBeUndefined();
  });

  it("has a place without a letter, such as notes that begin without a number", () => {
    expect(cutAt("Balo", [{ from: 0, to: 0 }])).toEqual([
      { text: "", of: [0] },
      { text: "Balo", of: [] },
    ]);
    expect(cutAt("Balo", [{ from: 4, to: 4 }]).at(-1)).toEqual({ text: "", of: [0] });
  });

  it("finds the end of a sign that the API has cut", () => {
    const long = `(${"𠮷".repeat(250)})`;
    const sign = `${Array.from(long).slice(0, 200).join("")}… (cut, 252 characters)`;
    expect(marked(`ab${long}c`, { at: 2, sign })).toBe(long);
    expect(rangeOf(`ab${long.replace("𠮷", "x")}c`, { at: 2, sign })).toBeUndefined();
    expect(rangeOf(long.slice(0, 420), { at: 0, sign })).toBeUndefined();
  });

  it("keeps the text to the last letter, also where ranges meet or are the same", () => {
    const text = " \u00a0a\r\n𠮷[1] b\u200b ";
    const ranges = [
      { from: 5, to: 9 },
      { from: 5, to: 9 },
      { from: 0, to: 6 },
      { from: 9, to: 9 },
    ];
    const pieces = cutAt(text, ranges);
    expect(joined(pieces)).toBe(text);
    expect(pieces.find((piece) => piece.text === "𠮷")?.of).toEqual([0, 1, 2]);
    expect(pieces.find((piece) => piece.text === "[1]")?.of).toEqual([0, 1]);
  });
});

describe("signs that were found", () => {
  it("finds each of them, with letters that count as two before it", () => {
    expect(signText("U+200B")).toBe("\u200b");
    expect(signText("U+1F319")).toBe("🌙");
    expect(signText("<b>")).toBe("<b>");
    expect(rangesOf("𠮷\u200ba\u200b", ["U+200B"])).toEqual([
      { from: 1, to: 2 },
      { from: 3, to: 4 },
    ]);
    expect(rangesOf("a <b>b</b> <b>", ["<b>", "</b>"])).toEqual([
      { from: 2, to: 5 },
      { from: 6, to: 10 },
      { from: 11, to: 14 },
    ]);
  });

  it("finds words in round brackets, and no numbers", () => {
    const text = "𠮷 (fe) (1) （野）";
    expect(cutAt(text, roundBrackets(text)).flatMap((p) => (p.of.length ? [p.text] : []))).toEqual([
      "(fe)",
      "（野）",
    ]);
  });

  it("names what nobody sees, and loses nothing", () => {
    const text = "a\u200b\u202eb c\u00a0\r\n\ufffd";
    const parts = unseenIn(text);
    expect(joined(parts)).toBe(text);
    expect(parts.flatMap((one) => one.code ?? [])).toEqual([
      "U+200B",
      "U+202E",
      "U+00A0",
      "U+000D",
      "U+000A",
      "U+FFFD",
    ]);
    expect(unseenIn("  ", true).map((one) => one.code)).toEqual(["U+0020", "U+0020"]);
  });
});

describe("a text that is divided by hand", () => {
  const all = (text: string): Run[] => [{ k: "text", s: text }];
  const text = (runs: readonly Run[]): string => runs.map((run) => run.s).join("");

  it("knows where a place of the field is, behind line ends and rare signs", () => {
    const raw = "a\r\nb\r𠮷c";
    // In the field: a, \n, b, \n, 𠮷 (two), c
    expect([0, 1, 2, 3, 4].map((at) => placeInText(raw, at))).toEqual([0, 1, 3, 4, 5]);
    expect(raw.slice(placeInText(raw, 4), placeInText(raw, 6))).toBe("𠮷");
    // In the middle of a letter: behind it.
    expect(placeInText(raw, 5)).toBe(7);
    expect(placeInText(raw, 99)).toBe(raw.length);
  });

  it("makes a piece of what was chosen, and joins the translation again", () => {
    const raw = "Balo [fe] zumi[1]";
    const one = markRun(all(raw), 5, 9, "added");
    expect(one).toEqual([
      { k: "text", s: "Balo " },
      { k: "added", s: "[fe]" },
      { k: "text", s: " zumi[1]" },
    ]);
    const two = markRun(one, 14, 17, "note");
    expect(two.at(-1)).toEqual({ k: "note", s: "[1]" });
    expect(markRun(two, 0, raw.length, "text")).toEqual(all(raw));
    expect(markRun(two, 4, 6, "text")).toEqual([
      { k: "text", s: "Balo [" },
      { k: "added", s: "fe]" },
      { k: "text", s: " zumi" },
      { k: "note", s: "[1]" },
    ]);
    expect(markRun(one, 3, 3, "note")).toEqual(one);
  });

  it("never loses or doubles a letter, whatever is chosen", () => {
    const raw = " 𠮷a [b]\r\n(1) ";
    let runs = all(raw);
    const kinds = ["added", "note", "label", "text"] as const;
    for (let from = 0; from <= raw.length; from++) {
      for (let to = from; to <= raw.length; to += 3) {
        runs = markRun(runs, from, to, kinds[(from + to) % 4]!);
        expect(text(runs)).toBe(raw);
        expect(runs.every((run) => run.s !== "")).toBe(true);
      }
    }
  });
});
