/** A field the API may leave out, or a form may leave empty. */
type Maybe<T> = T | null | undefined;

/**
 * Formats values for a reader. Text goes through the dictionary instead.
 *
 * Nothing in, nothing out: an empty value is "", never today, 1970 or zero.
 */
export interface Formatters {
  /** A calendar date, "2026-01-31": a birthday or a pay date, the same day everywhere. */
  date(isoDate: Maybe<string>): string;
  /** An instant, as the API sends every timestamp, shown in the given time zone. */
  dateTime(isoInstant: Maybe<string>): string;
  number(value: Maybe<number>): string;
  /** Picks the message for a count: plural(n, { one: t("…"), other: t("…") }). */
  plural(count: number, forms: PluralForms): string;
}

/** "other" is the one every language has. */
export type PluralForms = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;

/** When it is needed first: a slow phone takes 7 ms to make one of these, and every page begins here. */
function once<T>(make: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= make());
}

/**
 * timeZone defaults to the browser's. Instants must then only be formatted in
 * the browser: the server's zone is not the reader's, and the text it rendered
 * would not match on hydration.
 */
export function createFormatters(locale: string, timeZone?: string): Formatters {
  const date = once(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }),
  );
  const dateTime = once(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }),
  );
  const number = once(() => new Intl.NumberFormat(locale));
  const plurals = once(() => new Intl.PluralRules(locale));

  // A value that is not a date is shown as it came: format() would throw, and
  // take the whole page with it.
  const show = (format: Intl.DateTimeFormat, at: Date, raw: string): string =>
    Number.isNaN(at.getTime()) ? raw : format.format(at);

  return {
    date: (value) => (value ? show(date(), new Date(`${value}T00:00:00Z`), value) : ""),
    dateTime: (value) => (value ? show(dateTime(), new Date(value), value) : ""),
    number: (value) => (value == null ? "" : number().format(value)),
    plural: (count, forms) => forms[plurals().select(count)] ?? forms.other,
  };
}
