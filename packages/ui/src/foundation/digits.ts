/** Where the ten digits of each other script we have begin: Bangla, Persian, Arabic. */
const ZEROS = [0x09e6, 0x06f0, 0x0660];

/** Digits of another script as Latin ones; everything else stays. */
export function latinDigits(text: string): string {
  return text.replace(/[\u09e6-\u09ef\u06f0-\u06f9\u0660-\u0669]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code - (ZEROS.find((zero) => code >= zero && code < zero + 10) ?? code));
  });
}
