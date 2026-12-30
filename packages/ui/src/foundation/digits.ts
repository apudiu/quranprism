const BANGLA_ZERO = 0x09e6;

/** Bangla digits as Latin ones; everything else stays. */
export function latinDigits(text: string): string {
  return text.replace(/[\u09e6-\u09ef]/g, (d) => String(d.charCodeAt(0) - BANGLA_ZERO));
}
