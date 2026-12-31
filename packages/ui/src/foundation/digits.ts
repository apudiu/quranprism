/** Where the ten digits of each other script we have begin: Bangla, Persian, Arabic. */
const ZEROS = [0x09e6, 0x06f0, 0x0660];

/** Digits of another script as Latin ones; everything else stays. */
export function latinDigits(text: string): string {
  return text.replace(/[\u09e6-\u09ef\u06f0-\u06f9\u0660-\u0669]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code - (ZEROS.find((zero) => code >= zero && code < zero + 10) ?? code));
  });
}

const sets = new Map<string, readonly string[]>();

/**
 * Latin digits as the language of the page writes them (LOC-10): ۵ in Persian, ৫ in Bangla. For what
 * is no single number, such as "2:255" or "5 Dec 2026"; a count goes through createFormatters.
 */
export function localDigits(text: string, locale: string): string {
  let digits = sets.get(locale);
  if (!digits) {
    const format = new Intl.NumberFormat(locale);
    sets.set(locale, (digits = Array.from({ length: 10 }, (_, digit) => format.format(digit))));
  }
  return text.replace(/\d/g, (digit) => digits[Number(digit)]!);
}

/** "1.5" as ۱٫۵: beside Persian and Arabic digits a point looks like a zero. */
export function localNumber(number: string, locale: string): string {
  const text = localDigits(number, locale);
  return /[\u0660-\u0669\u06f0-\u06f9]/.test(text) ? text.replace(".", "\u066b") : text;
}
