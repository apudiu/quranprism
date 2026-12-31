// The expected values are what the API made of the same texts. Text and notes are invented.
import type { UnclearPlace } from "@qp/api-client";
import { describe, expect, it } from "vitest";

import { numberOf, stretchOf, whereTo } from "./signs";

const place = (at: number, sign: string, why: UnclearPlace["why"], over = {}): UnclearPlace => ({
  in: "text",
  at,
  sign,
  why,
  choices: ["note", "text"],
  ...over,
});
const inNotes = (at: number, sign: string, why: UnclearPlace["why"] = "note_bare_number") =>
  place(at, sign, why, { in: "notes" });

/** The part that becomes added words when the bracket at `at` is answered so. */
function added(raw: string, at: number, why: UnclearPlace["why"], others: UnclearPlace[] = []) {
  const one = place(at, Array.from(raw)[at]!, why);
  const found = stretchOf(raw, one, [one, ...others])!;
  return {
    text: Array.from(raw).slice(found.from, found.to).join(""),
    bracket: found.bracket,
    hasSigns: found.hasSigns,
  };
}

describe("how far added words go", () => {
  it("does not end at the sign of a note", () => {
    expect(added("zu [ba lo[1] re do", 3, "open_bracket")).toEqual({
      text: "[ba lo[1] re do",
      bracket: undefined,
      hasSigns: true,
    });
    expect(added("zu [1] ba] lo", 9, "closing_bracket")).toEqual({
      text: "zu [1] ba]",
      bracket: undefined,
      hasSigns: true,
    });
  });

  it("ends at the next bracket of any kind, which is not in it", () => {
    expect(added("𠮷 [ba lo (re) do", 2, "open_bracket")).toEqual({
      text: "[ba lo ",
      bracket: "(",
      hasSigns: false,
    });
    expect(added("(re) ba] do", 7, "closing_bracket")).toEqual({
      text: " ba]",
      bracket: ")",
      hasSigns: false,
    });
  });

  it("goes over a sign that is asked about, but not over brackets without a word", () => {
    const star = place(7, "{*}", "no_words");
    expect(added("zu [ba {*} lo", 3, "open_bracket", [star]).text).toBe("[ba {*} lo");
    const dots = place(7, "[...]", "no_words");
    expect(added("zu [ba [...] lo", 3, "open_bracket", [dots]).text).toBe("[ba ");
  });

  it("begins behind the printed number of the Ayah", () => {
    const number = place(0, "7.", "printed_number");
    expect(added("7. ba] lo", 5, "closing_bracket", [number]).text).toBe(" ba]");
    const other = place(0, "<3>", "other_number");
    expect(added("<3> ba] lo", 6, "closing_bracket", [other]).text).toBe("<3> ba]");
  });

  it("is only asked of a bracket without its partner", () => {
    const one = place(0, "[1]", "number_without_note");
    expect(stretchOf("[1] ba", one, [one])).toBeUndefined();
  });
});

describe("where the sign of a note leads", () => {
  it.each([
    ["[1]", "", [], "nowhere"],
    ["*", " \n", [], "nowhere"],
    ["[1]", "[1] fe", [], "note"],
    ["(1)", "[1] fe\n[2] gosu", [], "note"],
    ["¹", "[1] fe", [], "note"],
    ["[١]", "[1] fe", [], "note"],
    ["[3]", "[1] fe\n[2] gosu 3", [], "nowhere"],
    ["[1,2]", "[1] fe", [], "nowhere"],
    ["[1,2]", "[1] fe\n[2] gosu", [], "note"],
    ["1", "1. fe", [inNotes(0, "1.")], "asked"],
    ["[2]", "[1] fe [2] gosu", [inNotes(7, "[2]", "note_inside_line")], "asked"],
    // A note without a number belongs to every sign that is no plain number.
    ["*", "fe", [inNotes(0, "", "notes_without_number")], "note"],
    ["²", "fe", [inNotes(0, "", "notes_without_number")], "note"],
    ["[2]", "fe", [inNotes(0, "", "notes_without_number")], "nowhere"],
  ] as const)("%s, with the notes %j", (sign, notes, places, leads) => {
    expect(whereTo(sign, notes, places as readonly UnclearPlace[])).toBe(leads);
  });

  it("reads the digits of all scripts", () => {
    expect(["12", "۱۲", "१२", "¹²", "②", ""].map(numberOf)).toEqual([12, 12, 12, 12, -1, -1]);
  });
});
