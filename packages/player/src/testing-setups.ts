import * as fc from "fast-check";
import { ayahsOf } from "./check";

/** Random runs of joined Ayahs in a Surah, none over another. */
export const joinedIn = (surah: number): fc.Arbitrary<{ from: number; to: number }[]> =>
  fc
    .array(fc.integer({ min: 1, max: 4 }), {
      minLength: ayahsOf(surah),
      maxLength: ayahsOf(surah),
    })
    .map((lengths) => {
      const joined: { from: number; to: number }[] = [];
      let from = 1;
      for (const length of lengths) {
        const to = Math.min(ayahsOf(surah), from + length - 1);
        if (to > from) joined.push({ from, to });
        from = to + 1;
      }
      return joined;
    });
