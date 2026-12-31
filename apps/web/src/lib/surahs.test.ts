import { expect, it } from "vitest";

import { LANGUAGES } from "~/lib/i18n/languages";
import { findSurahs } from "~/lib/surahs";
import { surahList } from "~/server/stand-in";

const list = surahList("en");
const found = (typed: string, from = list) => findSurahs(from, typed).found.map((one) => one.id);

it("has all of the Quran, with a meaning in every language", () => {
  expect(list.map((one) => one.id)).toEqual(Array.from({ length: 114 }, (_, i) => i + 1));
  expect(list.reduce((sum, one) => sum + one.ayah_count, 0)).toBe(6236);
  for (const language of LANGUAGES) {
    for (const surah of surahList(language)) {
      expect(surah.meaning.trim(), `${language} ${surah.id}`).not.toBe("");
      // Nobody who speaks the language has read them yet (S49).
      expect(surah.meaning_reviewed).toBe(false);
    }
  }
});

it.each([
  ["", 114],
  ["baqarah", [2]],
  ["al baqara", [2]],
  ["AL-BAQARAH", [2]],
  ["ma'idah", [5]],
  ["maidah", [5]],
  ["البقرة", [2]],
  ["112", [112]],
  ["۱۱۲", [112]],
  ["১১২", [112]],
  ["115", []],
  ["0", []],
  ["-", []],
  ["no such surah", []],
])("finds for %j %j (LSN-10)", (typed, ids) => {
  if (typeof ids === "number") expect(found(typed)).toHaveLength(ids);
  else expect(found(typed)).toEqual(ids);
});

it("finds a meaning in the language of the page", () => {
  expect(found("vache", surahList("fr"))).toEqual([2]);
  expect(found("黄牛", surahList("zh-Hans"))).toEqual([2]);
});

it.each(["2:255", "2 255", "2.255", "۲:۲۵۵", "২:২৫৫"])("finds an Ayah by %s", (typed) => {
  const { found, ayah } = findSurahs(list, typed);
  expect([found.map((one) => one.id), ayah]).toEqual([[2], 255]);
});

it.each(["2:287", "2:0", "115:1"])("knows no Ayah %s", (typed) => expect(found(typed)).toEqual([]));
