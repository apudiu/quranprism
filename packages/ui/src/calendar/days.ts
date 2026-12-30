/**
 * Calendar dates as "2026-12-05" and months as "2026-12", from end to end. They
 * sort as text, and are the same day everywhere. The Date objects here count
 * days in UTC, where no clock is ever moved, and never leave this file.
 */

const DAY_MS = 86_400_000;

const two = (n: number): string => String(n).padStart(2, "0");

const toUtc = (day: string): number => Date.parse(`${day}T00:00:00Z`);
const fromUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The day of that year, month (1 to 12) and date, or undefined when there is none: 31 February. */
export function dayOf(year: number, month: number, date: number): string | undefined {
  if (month < 1 || month > 12 || date < 1 || date > daysInMonth(year, month)) return undefined;
  return `${String(year).padStart(4, "0")}-${two(month)}-${two(date)}`;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Whether it is a day that exists, written as the API writes it. */
export function isDay(value: string | null | undefined): value is string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  return !!parts && dayOf(Number(parts[1]), Number(parts[2]), Number(parts[3])) === value;
}

export const addDays = (day: string, count: number): string => fromUtc(toUtc(day) + count * DAY_MS);

/** 0 is Sunday. */
export const weekdayOf = (day: string): number => new Date(toUtc(day)).getUTCDay();

export const monthOf = (day: string): string => day.slice(0, 7);
export const dateOf = (day: string): number => Number(day.slice(8));

export function addMonths(month: string, count: number): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  const months = year * 12 + number - 1 + count;
  return `${String(Math.floor(months / 12)).padStart(4, "0")}-${two((months % 12) + 1)}`;
}

export function monthsBetween(from: string, to: string): number {
  const count = (month: string): number => {
    const [year = 0, number = 1] = month.split("-").map(Number);
    return year * 12 + number;
  };
  return count(to) - count(from);
}

/** The same date in another month, or its last day where there is none. */
export function moveMonths(day: string, count: number): string {
  const month = addMonths(monthOf(day), count);
  const days = daysOf(month);
  return days[Math.min(dateOf(day), days.length) - 1] ?? day;
}

/** Every day of a month. */
export function daysOf(month: string): string[] {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return Array.from({ length: daysInMonth(year, number) }, (_, i) => `${month}-${two(i + 1)}`);
}

/** The first and the last day of the week of a day. Weeks start on Sunday. */
export const weekStart = (day: string): string => addDays(day, -weekdayOf(day));
export const weekEnd = (day: string): string => addDays(day, 6 - weekdayOf(day));

/** The weeks that a month touches, with the days before and after it that fill them. */
export function weeksOf(month: string): string[][] {
  const days = daysOf(month);
  const weeks: string[][] = [];
  const last = days.at(-1) ?? "";
  for (let start = weekStart(days[0] ?? ""); start <= last; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return weeks;
}

/** The nearest day that is allowed. */
export function clampDay(day: string, min?: string, max?: string): string {
  if (min && day < min) return min;
  return max && day > max ? max : day;
}
