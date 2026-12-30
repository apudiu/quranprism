/** The names of days and months in the language of the page. */

const cache = new Map<string, Intl.DateTimeFormat>();

function format(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(options);
  let found = cache.get(key);
  if (!found) {
    // Counted in UTC, like the days themselves, and in their calendar: Persian has another by itself.
    const same = { ...options, timeZone: "UTC", calendar: "gregory" };
    cache.set(key, (found = new Intl.DateTimeFormat(locale, same)));
  }
  return found;
}

const at = (day: string): Date => new Date(`${day}T00:00:00Z`);

/** "December 2026". */
export const monthName = (month: string, locale: string): string =>
  format(locale, { month: "long", year: "numeric" }).format(at(`${month}-01`));

/** "Wednesday 23 December 2026", as a screen reader says it. */
export const fullDay = (day: string, locale: string, year?: "no year"): string =>
  format(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(year ? {} : { year: "numeric" }),
  })
    .format(at(day))
    .replace(",", "");

/** "Wed", "W" or "Wednesday". */
export const weekdayName = (
  day: string,
  locale: string,
  width: "long" | "short" | "narrow",
): string => format(locale, { weekday: width }).format(at(day));

/** Above a column of a calendar: "Wed", and one letter where the language has no short name. */
export function weekdayHead(day: string, locale: string): string {
  const short = weekdayName(day, locale, "short");
  return short === weekdayName(day, locale, "long") ? weekdayName(day, locale, "narrow") : short;
}

/** The twelve names, in both lengths, for reading what somebody typed. */
export function monthNames(locale: string, width: "long" | "short"): string[] {
  return Array.from({ length: 12 }, (_, i) =>
    format(locale, { month: width }).format(at(`2026-${String(i + 1).padStart(2, "0")}-01`)),
  );
}

/** The seven names from Sunday, in both lengths, for the same. */
export function weekdayNames(locale: string, width: "long" | "short"): string[] {
  return Array.from({ length: 7 }, (_, i) => weekdayName(`2026-02-0${i + 1}`, locale, width));
}
