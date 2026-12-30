/** A time of day as a person types it, and as the field shows it. */

import { formatTime } from "../../foundation/moment";
import { tidied } from "./typed";

const TIME =
  /^(?:(\d{1,2})(?:(?: *[:.] *| +)(\d\d)(?::00)?)?|(\d{1,2})(\d\d)) *(?:([ap])\.?(?: ?m\.?)?)?$/;

/**
 * What was typed as "21:30", "" for nothing, undefined for what is no time.
 * 9, 930, 9:30, 9 30, 9.30 pm and 21:30 are times, and so is 9:30:00 AM out of a
 * spreadsheet. Without am or pm the clock has 24 hours: 9 is in the morning.
 * 12 am is midnight and 12 pm is noon.
 */
export function parseTime(typed: string): string | undefined {
  const text = tidied(typed).toLowerCase();
  if (text === "") return "";
  const parts = TIME.exec(text);
  if (!parts) return undefined;
  const [, h = parts[3], m = parts[4] ?? "0", , , half] = parts;
  let hour = Number(h);
  const minute = Number(m);
  if (minute > 59 || hour > 23) return undefined;
  if (half) {
    // "21:30 pm" says the same thing twice, and "13 am" two different ones.
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (half === "p" ? 12 : 0);
  }
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Whether it can only mean midnight: 24:00, 2400 and 0 am. It is not read: is that the start or the end of the day? */
export const isMidnight = (typed: string): boolean =>
  /^(?:24(?: ?[:.]? ?00){0,2}|00?(?: ?[:.]? ?00){0,2} ?a\.?(?: ?m\.?)?)$/i.test(tidied(typed));

/** "21:30", and "21:30:00" as some routes send it, as "9:30 pm". */
export function writeTime(time: string | null | undefined, locale: string): string {
  const parts = /^(\d\d:\d\d)(:\d\d)?$/.exec(time ?? "");
  if (!parts) return time ?? "";
  // On a day in UTC, so that no zone moves it. A plain space, which a person can delete.
  return formatTime(`2026-01-01T${parts[1] ?? ""}:00Z`, locale, "UTC").replaceAll("\u00a0", " ");
}
