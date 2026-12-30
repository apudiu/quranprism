import { describe, expect, test } from "vitest";

import { daysOf } from "../../calendar/days";
import { parseDate, readTyped, writeDate, type DateReading } from "./date-text";
import { fractionAsDecimal, isLess, isStep, parseNumber } from "./number-text";
import { isMidnight, parseTime, writeTime } from "./time-text";

const read = (text: string, how?: DateReading): string | undefined => parseDate(text, "en-GB", how);

describe("a typed date", () => {
  test.each([
    ["5/12/26", "2026-12-05"],
    ["05/12/2026", "2026-12-05"],
    ["5-12-2026", "2026-12-05"],
    ["5.12.2026", "2026-12-05"],
    ["5 12 26", "2026-12-05"],
    [" 5 / 12 / 26 ", "2026-12-05"],
    ["5 dec 2026", "2026-12-05"],
    ["5 Dec. 26", "2026-12-05"],
    ["5-DECEMBER-2026", "2026-12-05"],
    ["5 sep 2026", "2026-09-05"],
    ["5 Sept 2026", "2026-09-05"],
    ["Dec 5, 2026", "2026-12-05"],
    ["2026-12-05", "2026-12-05"],
    ["29/2/28", "2028-02-29"],
    ["৫/১২/২৬", "2026-12-05"],
    ["০৫-১২-২০২৬", "2026-12-05"],
    ["۰۵/۱۲/۲۰۲۶", "2026-12-05"],
    ["٠٥/١٢/٢٠٢٦", "2026-12-05"],
    ["৫ Dec ২০২৬", "2026-12-05"],
    ["5th December, 2026", "2026-12-05"],
    ["December 5th 2026", "2026-12-05"],
    ["Saturday, 5 December 2026", "2026-12-05"],
    ["Sat 5/12/2026", "2026-12-05"],
    ["5 Dec 2026, Sat.", "2026-12-05"],
    ["৫ ডিসেম্বর ২০২৬", "2026-12-05"],
    ["১৬ই ডিসেম্বর, ২০২৬", "2026-12-16"],
    ["শনিবার, ৫ ডিসেম্বর ২০২৬", "2026-12-05"],
    // Both spellings are in use.
    ["১ জানুয়ারি ২০২৬", "2026-01-01"],
    ["১ জানুয়ারী ২০২৬", "2026-01-01"],
    ["১ আগষ্ট ২০২৬", "2026-08-01"],
    ["5\u201312\u20132026", "2026-12-05"],
    ["5 \u2014 12 \u2014 2026", "2026-12-05"],
    // What comes along from a spreadsheet or a chat, and is not seen.
    ["\u200e05/12/2026", "2026-12-05"],
    ["\u20685/12/2026\u2069", "2026-12-05"],
    ["5\u00a0Dec\u00a02026\t", "2026-12-05"],
    ["5-12-26", "2026-12-05"],
    ["26-12-85", "1985-12-26"],
    // With dashes as with strokes: the day first.
    ["25-12-26", "2026-12-25"],
    ["05-12-26", "2026-12-05"],
    ["26-12-05", "2005-12-26"],
    ["26-12-31", "2031-12-26"],
    ["২৫-১২-২৬", "2026-12-25"],
    ["৫ আগ ২০২৬", "2026-08-05"],
    ["৫ আগ. ২৬", "2026-08-05"],
    ["\u200b", ""],
    ["", ""],
    ["  ", ""],
  ])("%s is %s", (typed, day) => {
    expect(read(typed)).toBe(day);
  });

  test.each([
    "31/2/26",
    "29/2/26",
    "31/4/2026",
    "13/13/26",
    "12/25/26",
    "0/12/26",
    "5/0/26",
    "5/12",
    "5 dec",
    "dec 2026",
    "5/12/6",
    "5/12/226",
    "5/12/20226",
    "5/12/0202",
    "5//12/26",
    "-5/12/26",
    "5/12/-26",
    "5/12/26/1",
    "5 ju 26",
    "5 ma 26",
    "5 foo 26",
    "051226",
    "today",
    "5 5 dec 2026",
    // January and July; two letters are too few.
    "৫ জা ২০২৬",
    "5 ja 2026",
    "5 Dec 26th",
    "12/5th/26",
    "Friday, 5 December 2026",
    "Sat 5 Dec",
    "someday 5 Dec 2026",
    "৫ পৌষ ২০২৬",
    "5/12/2026 0:00",
    "2026-12-05T18:30:00Z",
  ])("%s is no date, and nothing is made of it", (typed) => {
    expect(read(typed)).toBeUndefined();
  });

  test("two digits of a year mean 1950 to 2049", () => {
    expect(read("1/1/49")).toBe("2049-01-01");
    expect(read("1/1/50")).toBe("1950-01-01");
    expect(read("1/1/00")).toBe("2000-01-01");
    expect(read("29/2/00")).toBe("2000-02-29");
  });

  test("only for a birth date they are in the past, as seen from today", () => {
    const born = { birth: true, today: "2026-12-23" };
    expect(read("3/4/40", born)).toBe("1940-04-03");
    expect(read("3/4/49", born)).toBe("1949-04-03");
    expect(read("3/4/50", born)).toBe("1950-04-03");
    expect(read("3/4/85", born)).toBe("1985-04-03");
    // A child of this month, and somebody who would be born tomorrow.
    expect(read("23/12/26", born)).toBe("2026-12-23");
    expect(read("24/12/26", born)).toBe("1926-12-24");
    expect(read("29/2/28", born)).toBe("1928-02-29");
    // Four digits are what they are.
    expect(read("3/4/2040", born)).toBe("2040-04-03");
    // Before it is known what today is, nothing is guessed.
    expect(read("3/4/40", { birth: true })).toBeUndefined();
    expect(read("3/4/85", { birth: true })).toBe("1985-04-03");
  });

  test.each(["en-GB", "en-US", "en-IN", "bn-BD", "de-DE", "fa"])(
    "what the field shows is read as the same day in %s",
    (locale) => {
      for (let month = 1; month <= 12; month++) {
        for (const day of daysOf(`2026-${String(month).padStart(2, "0")}`)) {
          expect(parseDate(writeDate(day, locale), locale)).toBe(day);
        }
      }
    },
  );

  test("is shown with the day first and all of the year", () => {
    expect(writeDate("2026-12-05", "en-GB")).toBe("5 Dec 2026");
    expect(writeDate("2026-09-05", "en-GB")).toBe("5 Sept 2026");
    expect(writeDate("2026-12-05", "en-US")).toBe("5 Dec 2026");
    expect(writeDate(null, "en-GB")).toBe("");
  });
});

describe("a typed time", () => {
  test.each([
    ["9", "09:00"],
    ["930", "09:30"],
    ["0930", "09:30"],
    ["2130", "21:30"],
    ["9:30", "09:30"],
    ["9.30", "09:30"],
    ["9:30 pm", "21:30"],
    ["9:30PM", "21:30"],
    ["9:30 p.m.", "21:30"],
    ["9pm", "21:00"],
    ["9 p", "21:00"],
    ["930pm", "21:30"],
    ["21:30", "21:30"],
    ["0", "00:00"],
    ["00:15", "00:15"],
    ["12", "12:00"],
    ["12 am", "00:00"],
    ["12:30 am", "00:30"],
    ["12 pm", "12:00"],
    ["12:30 pm", "12:30"],
    ["1 am", "01:00"],
    ["11:59 pm", "23:59"],
    ["৯:৩০ pm", "21:30"],
    ["২১৩০", "21:30"],
    ["9 30", "09:30"],
    ["9 30 pm", "21:30"],
    ["9:30:00 AM", "09:30"],
    ["09:30:00", "09:30"],
    ["9:30\u202fPM", "21:30"],
    ["9:30  pm", "21:30"],
    ["\u200e9:30", "09:30"],
    ["", ""],
  ])("%s is %s", (typed, time) => {
    expect(parseTime(typed)).toBe(time);
  });

  test.each([
    "24:00",
    "25",
    "9:60",
    "960",
    "9:5",
    "0 am",
    "13 pm",
    "21:30 pm",
    "9:30:15",
    "9\t30",
    "9 5",
    "9 30 00 15",
    "9 to 5",
    "nine",
    "12345",
    "-9",
    "pm",
  ])("%s is no time", (typed) => {
    expect(parseTime(typed)).toBeUndefined();
  });

  test("every minute of the day is read as it is shown", () => {
    for (let i = 0; i < 1440; i++) {
      const time = `${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`;
      expect(parseTime(writeTime(time, "en-GB"))).toBe(time);
    }
    expect(writeTime("21:30:00", "en-GB")).toBe("9:30 pm");
    expect(writeTime("00:05", "en-GB")).toBe("12:05 am");
    expect(writeTime(null, "en-GB")).toBe("");
  });
});

describe("a typed number", () => {
  test.each([
    ["1.5", "1.5"],
    ["01.50", "1.5"],
    [".5", "0.5"],
    ["2.", "2"],
    ["-1", "-1"],
    ["\u22121.5", "-1.5"],
    ["+2", "2"],
    ["-0", "0"],
    ["1,250", "1250"],
    ["1,00,000", "100000"],
    ["১২.৫", "12.5"],
    [" 1.5\t", "1.5"],
    ["\u200b1.5", "1.5"],
    ["1 000", "1000"],
    ["1\u202f000.5", "1000.5"],
    ["1 00 000", "100000"],
    ["- 1", "-1"],
    ["", ""],
  ])("%s is %s", (typed, number) => {
    expect(parseNumber(typed)).toBe(number);
  });

  // Two numbers, or two cells of a spreadsheet, are not one.
  test.each([
    "1 5",
    "8\t5",
    "8\t500",
    "1 0000",
    "12 34",
    "1 000 5",
    "1. 5",
    "1,5",
    "1.5.0",
    "1,2,3",
    "abc",
    ".",
    "-",
    "1e3",
    "5 days",
    "½",
    "--1",
  ])("%s is no number", (typed) => {
    expect(parseNumber(typed)).toBeUndefined();
  });

  test("steps and limits are exact, where binary numbers are not", () => {
    expect(isStep("0.3", "0.1")).toBe(true);
    expect(isStep("1.5", "0.5")).toBe(true);
    expect(isStep("-1.5", "0.5")).toBe(true);
    expect(isStep("1.25", "0.5")).toBe(false);
    expect(isLess("9.9", "10")).toBe(true);
    expect(isLess("-1", "0")).toBe(true);
    expect(isLess("-0.5", "-1")).toBe(false);
    expect(isLess("99999999999999999.1", "99999999999999999.2")).toBe(true);
  });
});

test.each([
  ["31/2/26", { kind: "monthEnds", month: "2026-02", days: 28 }],
  ["29 feb 2027", { kind: "monthEnds", month: "2027-02", days: 28 }],
  ["2026-06-31", { kind: "monthEnds", month: "2026-06", days: 30 }],
  ["৩১/২/২৮", { kind: "monthEnds", month: "2028-02", days: 29 }],
  ["12/25/2026", { kind: "dayFirst", instead: "25/12/2026" }],
  ["12/25/26", { kind: "dayFirst", instead: "25/12/2026" }],
  ["Friday, 5 December 2026", { kind: "weekday", day: "2026-12-05" }],
  ["5-12-226", { kind: "year" }],
  ["12-25-26", { kind: "dayFirst", instead: "25/12/2026" }],
  ["5/12/226", { kind: "year" }],
  ["5/12/6", { kind: "year" }],
  // Turned round it is no day either.
  ["2/30/2026", { kind: "unreadable" }],
  ["13/13/26", { kind: "unreadable" }],
  ["45/2/26", { kind: "unreadable" }],
  ["0/2/26", { kind: "unreadable" }],
  ["31/2", { kind: "unreadable" }],
  ["5/12/0202", { kind: "unreadable" }],
])("%s is refused because of %o", (typed, problem) => {
  expect(readTyped(typed, "en-GB")).toEqual({ problem });
});

test("the end of a month is that of the century a birth date is in", () => {
  // 1940 had a 29 February, and 2041 is not asked about.
  const born = { birth: true, today: "2026-12-23" };
  expect(readTyped("30/2/40", "en-GB", born)).toEqual({
    problem: { kind: "monthEnds", month: "1940-02", days: 29 },
  });
});

test.each([
  ["½", "0.5"],
  ["1½", "1.5"],
  ["1 1/2", "1.5"],
  ["1/2", "0.5"],
  ["2 ¾", "2.75"],
  ["১ ১/২", "1.5"],
  ["3\u20448", "0.375"],
  // One and a half without its space, or eleven halves.
  ["11/2", undefined],
  ["1/3", undefined],
  ["⅓", undefined],
  ["1/0", undefined],
  ["5/12/26", undefined],
])("%s could be written as %s, and is not read", (typed, decimal) => {
  expect(parseNumber(typed)).toBeUndefined();
  expect(fractionAsDecimal(typed)).toBe(decimal);
});

test("midnight has one way to be written", () => {
  for (const text of ["24:00", "2400", "24", "24:00:00", "0 am", "00:00 AM", "২৪:০০"]) {
    expect(parseTime(text), text).toBeUndefined();
    expect(isMidnight(text), text).toBe(true);
  }
  for (const text of ["24:30", "0:30 am", "25", "0 pm", "12 am", ""]) {
    expect(isMidnight(text), text).toBe(false);
  }
});
