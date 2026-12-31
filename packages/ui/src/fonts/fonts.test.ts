/// <reference types="vite/client" />
import { expect, test } from "vitest";

import css from "./fonts.css?raw";

const faces = css.split("@font-face").slice(1);
/** The characters a face answers for, as its unicode-range says. */
function answersFor(family: string): (code: number) => boolean {
  const ranges = faces
    .filter((face) => face.includes(`font-family: "${family}"`))
    .flatMap((face) => [...face.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/g)])
    .map(([, from = "", to = from]) => [parseInt(from, 16), parseInt(to, 16)] as const);
  return (code) => ranges.some(([from, to]) => code >= from && code <= to);
}
const missing = (family: string, text: string): string[] =>
  [...text].filter((letter) => !answersFor(family)(letter.codePointAt(0)!));

test("the face of the verses has every character of the Tanzil text (CMP-6)", () => {
  // As the file of Uthmani v1.1 has them, counted once. subset.py looks into the font itself.
  const QURAN =
    " ءأؤإئابةتثجحخدذرزسشصضطظعغ" +
    "\u0640فقكلمنهوىي\u064b\u064c\u064d\u064e\u064f\u0650\u0651\u0652\u0653\u0654\u0670ٱ" +
    "\u06d6\u06d7\u06d8\u06d9\u06da\u06db\u06dc\u06de\u06df\u06e0\u06e2\u06e3\u06e5\u06e6" +
    "\u06e7\u06e8\u06e9\u06ea\u06eb\u06ec\u06ed";
  expect(new Set(QURAN).size).toBe(70);
  expect(missing("Amiri Quran", QURAN)).toEqual([]);
});

test("every script of the interface but Chinese is served by us (LOC-10)", () => {
  expect(missing("Anek", "Écouter, à l’œuvre « ç » – … শুনুন ৫২")).toEqual([]);
  expect(missing("Anek", "Al-Fātiḥah, aṣ-Ṣāffāt, aẓ-Ẓuḥā, ʿAbasa, al-Aʾrāf")).toEqual([]);
  expect(missing("Vazirmatn", "گوش‌دهید،پژچکی۰۱۲۳۴۵۶۷۸۹؟")).toEqual([]);
});
