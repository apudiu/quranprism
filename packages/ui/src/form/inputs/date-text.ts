/** A date as a person types it, and as the field shows it. */

import { localDigits } from "../../foundation/digits";
import { dayOf, daysOf, weekdayOf } from "../../calendar/days";
import { monthNames, weekdayNames } from "../../calendar/names";
import { tidied, visible } from "./typed";

/** One spelling for the two that are in use: জানুয়ারী and জানুয়ারি, আগষ্ট and আগস্ট. */
const plain = (text: string): string =>
  visible(text)
    .normalize("NFC")
    .toLowerCase()
    .replaceAll(".", "")
    .replaceAll("\u09c0", "\u09bf")
    .replaceAll("\u09b7\u09cd\u099f", "\u09b8\u09cd\u099f");

// Written here, because not every browser has them, whatever the language of the page is.
const BANGLA_MONTHS = "জানুয়ারি ফেব্রুয়ারি মার্চ এপ্রিল মে জুন জুলাই আগস্ট সেপ্টেম্বর অক্টোবর নভেম্বর ডিসেম্বর".split(
  " ",
);
const BANGLA_WEEKDAYS = "রবিবার সোমবার মঙ্গলবার বুধবার বৃহস্পতিবার শুক্রবার শনিবার".split(" ");

type Names = string[][];
const known = new Map<string, { months: Names; weekdays: Names }>();

/** What each month and weekday is called: in the language of the page, in English and in Bangla. */
function namesOf(locale: string): { months: Names; weekdays: Names } {
  let names = known.get(locale);
  if (!names) {
    const collect = (of: (locale: string, width: "long" | "short") => string[], more: string[]) => {
      const lists = [locale, "en-GB", "en-US"].flatMap((l) => [of(l, "long"), of(l, "short")]);
      return more.map((name, i) => [...lists.map((list) => plain(list[i] ?? "")), plain(name)]);
    };
    names = {
      months: collect(monthNames, BANGLA_MONTHS),
      weekdays: collect(weekdayNames, BANGLA_WEEKDAYS),
    };
    known.set(locale, names);
  }
  return names;
}

/** 11 for "dec", "Dec." and "december"; undefined when it could be two of them, or none. */
function find(word: string, names: Names): number | undefined {
  const typed = plain(word);
  const exact = names.findIndex((list) => list.includes(typed));
  if (exact >= 0) return exact;
  // আগ is how browsers shorten August; two letters of any other name are too few.
  if (typed.length < 3 && typed !== "আগ") return undefined;
  const found = names.flatMap((list, i) => (list.some((n) => n.startsWith(typed)) ? [i] : []));
  return found.length === 1 ? found[0] : undefined;
}

export interface DateReading {
  /** Two digits of a year are in the past: 3/4/40 is in 1940. */
  birth?: boolean;
  /** Which past that is. */
  today?: string;
}

/** Why a text is no date. "unreadable" is all the rest. */
export type DateProblem =
  | { kind: "unreadable" }
  /** 5/12/226 has a slip in it, and 5/12/6 is short of a digit. */
  | { kind: "year" }
  /** 31/2/26 */
  | { kind: "monthEnds"; month: string; days: number }
  /** 12/25/2026, with the date as it should have been written. */
  | { kind: "dayFirst"; instead: string }
  /** Friday, 5 December 2026, which is another weekday. */
  | { kind: "weekday"; day: string };

type Read = { day: string } | { problem: DateProblem };

const UNREADABLE: Read = { problem: { kind: "unreadable" } };
const YEAR: Read = { problem: { kind: "year" } };

/** 1900 to 2199: "0202" is a slip, not a year. */
const FOUR = /^(19|20|21)\d\d$/;
const DATE = /^\d{1,2}$/;
/** 5th, and ৫ই, ১লা or ১৯শে as it is written in Bangla. */
const ORDINAL = /^(\d{1,2})(?:st|nd|rd|th|ই|লা|রা|ঠা|শে)$/i;

const two = (n: number): string => String(n).padStart(2, "0");

/**
 * Two digits of a year mean 1950 to 2049. For a birth date they are in the past,
 * and unknown until it is known what today is. Never the limits of the field:
 * they refuse a date, and do not make another one of it.
 */
function fullYear(year: string, month: number, date: number, how: DateReading): number | undefined {
  if (FOUR.test(year)) return Number(year);
  if (!/^\d\d$/.test(year)) return undefined;
  const short = Number(year);
  if (short >= 50) return 1900 + short;
  if (!how.birth) return 2000 + short;
  if (!how.today) return undefined;
  return `${2000 + short}-${two(month)}-${two(date)}` > how.today ? 1900 + short : 2000 + short;
}

/**
 * Reads a date, or says why not. The day comes first, always: 5/12/26 is in
 * December. The year first is read too, when it has four digits. A missing year
 * is not made up. Two digits first are the day, with dashes too: 26-12-05 is in
 * 2005, as the field shows when it is left.
 */
export function readTyped(typed: string, locale: string, how: DateReading = {}): Read {
  // The dashes of a phone and of a word processor.
  const text = tidied(typed).replace(/[\u2010-\u2015\u2212]/g, "-");
  // A sign before or after it, or two in a row, is a slip: 5//12/26.
  if (!/^[^,./-].*[^,/-]$/.test(text) || /[/-]\s*[,./-]|[,.]\s*[,./-]/.test(text))
    return UNREADABLE;

  const { months, weekdays } = namesOf(locale);
  let parts = text.split(/\s*[\s,./-]\s*/).filter(Boolean);
  let weekday: number | undefined;
  if (parts.length === 4) {
    // Before the date or after it.
    const at = [0, 3].find((i) => find(parts[i] ?? "", weekdays) !== undefined);
    if (at === undefined) return UNREADABLE;
    weekday = find(parts[at] ?? "", weekdays);
    parts = parts.filter((_, i) => i !== at);
  }
  if (parts.length !== 3) return UNREADABLE;
  // 26th is a day, wherever it stands.
  const ordinalAt = parts.findIndex((part) => ORDINAL.test(part));
  parts = parts.map((part, i) => (i === ordinalAt ? part.replace(ORDINAL, "$1") : part));
  const b = parts[1] ?? "";

  const wordAt = parts.findIndex((p) => !/^\d+$/.test(p));
  const monthAt = wordAt === -1 ? 1 : wordAt;
  const [first = 0, last = 0] = [0, 1, 2].filter((i) => i !== monthAt);
  const [dateAt, yearAt] = FOUR.test(parts[first] ?? "") ? [last, first] : [first, last];
  const [date = "", year = ""] = [parts[dateAt], parts[yearAt]];
  const month = wordAt === -1 ? Number(b) : (find(parts[wordAt] ?? "", months) ?? -1) + 1;
  if (ordinalAt !== -1 && ordinalAt !== dateAt) return UNREADABLE;
  if (wordAt === -1 && !DATE.test(b)) return UNREADABLE;
  if (!DATE.test(date) || !/^\d+$/.test(year)) return UNREADABLE;
  const on = Number(date);

  if (wordAt === -1 && month > 12 && yearAt === 2) {
    const full = fullYear(year, on, month, how);
    const swapped = full && dayOf(full, on, month);
    return swapped
      ? { problem: { kind: "dayFirst", instead: `${month}/${on}/${full}` } }
      : UNREADABLE;
  }
  if (month < 1 || month > 12 || on < 1 || on > 31) return UNREADABLE;

  const full = fullYear(year, month, on, how);
  if (full === undefined) return year.length === 4 ? UNREADABLE : YEAR;
  const day = dayOf(full, month, on);
  if (!day) {
    const ending = `${full}-${two(month)}`;
    return { problem: { kind: "monthEnds", month: ending, days: daysOf(ending).length } };
  }
  if (weekday !== undefined && weekday !== weekdayOf(day))
    return { problem: { kind: "weekday", day } };
  return { day };
}

/** What was typed as "2026-12-05", "" for nothing, undefined for what is no date. */
export function parseDate(typed: string, locale: string, how?: DateReading): string | undefined {
  if (tidied(typed) === "") return "";
  const read = readTyped(typed, locale, how);
  return "day" in read ? read.day : undefined;
}

/** "5 Dec 2026": the day first, whatever the language, in its digits. */
export function writeDate(day: string | null | undefined, locale: string): string {
  if (!day) return "";
  const [year = "", month = "", date = ""] = day.split("-");
  const name = monthNames(locale, "short")[Number(month) - 1];
  return name ? localDigits(`${Number(date)} ${name} ${year}`, locale) : day;
}
