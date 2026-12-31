/** Dates and times as text. */

const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(options);
  let format = cache.get(key);
  if (!format) cache.set(key, (format = new Intl.DateTimeFormat(locale, options)));
  return format;
}

const isDay = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Whether a value names a moment, which is another day elsewhere, or is no date at all. */
export function needsZone(value: string): boolean {
  return !isDay(value) && !Number.isNaN(Date.parse(value));
}

/**
 * "5 Dec 2026", or "Sat 5 Dec" when `weekday`. A calendar date is the same day
 * everywhere; a moment is the day it was in `zone`.
 */
export function formatDate(
  value: string,
  locale: string,
  options: { zone?: string; weekday?: boolean } = {},
): string {
  // Noon, so that no zone the formatter could be given moves the day.
  const at = new Date(isDay(value) ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(at.getTime())) return value;
  const timeZone = isDay(value) ? "UTC" : options.zone;
  const text = formatter(locale, {
    day: "numeric",
    month: "short",
    ...(options.weekday ? { weekday: "short" } : { year: "numeric" }),
    timeZone,
  }).format(at);
  return options.weekday ? text.replace(",", "") : text;
}

/**
 * "9:21 am", as the clock showed it in `zone`. English has am and pm, like the field for a time;
 * every other language its own way, such as 21:21 in French.
 */
export function formatTime(value: string, locale: string, zone: string): string {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  return formatter(locale, {
    hour: "numeric",
    minute: "2-digit",
    ...(locale.startsWith("en") ? { hourCycle: "h12" } : {}),
    timeZone: zone,
  })
    .format(at)
    .replace(/\u202f/g, "\u00a0")
    .toLowerCase();
}

/** Whether two zones have different clocks at that moment. Their names do not say: Asia/Dacca is Asia/Dhaka. */
export function clocksDiffer(value: string, zone: string, other: string): boolean {
  if (zone === other) return false;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return false;
  const offset = (timeZone: string): string | undefined =>
    formatter("en-GB", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value;
  return offset(zone) !== offset(other);
}

/** "Asia/Dhaka" is Dhaka. */
export const zoneCity = (zone: string): string =>
  (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");
