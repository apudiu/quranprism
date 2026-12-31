/** What was typed into a field, without the blanks around it. */
export function typed(fields: FormData, name: string): string {
  const value = fields.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Only what is another value than in the record: a colleague may have changed the rest since the
 * page read it, and it would be taken back without a word.
 */
export function changesOf<T extends object>(record: T, now: Partial<T>): Partial<T> {
  return Object.fromEntries(
    Object.entries(now).filter(([name, value]) => record[name as keyof T] !== value),
  ) as Partial<T>;
}

/** A slug as the API takes it: small letters and digits, with single hyphens between them. */
export const isSlug = (text: string): boolean => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(text);
