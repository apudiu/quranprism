import { expect, it } from "vitest";

import { latinDigits, localDigits, localNumber } from "./digits";
import { withoutLetters } from "./number-keys";

it.each([
  ["en-GB", "2:255", "1.5"],
  ["fr", "2:255", "1.5"],
  ["zh-Hans", "2:255", "1.5"],
  ["fa", "۲:۲۵۵", "۱٫۵"],
  ["bn", "২:২৫৫", "১.৫"],
])("digits are those of the language: %s", (locale, reference, number) => {
  expect(localDigits("2:255", locale)).toBe(reference);
  expect(localNumber("1.5", locale)).toBe(number);
  expect(latinDigits(localDigits("0123456789", locale))).toBe("0123456789");
});

it("the point and the comma of a Persian number are no letters", () => {
  expect(withoutLetters("۱٬۵۰۰٫۵ روز")).toBe("۱٬۵۰۰٫۵ ");
});
