/** Days, hours and percentages. Decimal strings, like money: 0.1 is no binary number. */

import { tidied } from "./typed";

/** Digits, with commas or with spaces between the thousands: 1,00,000 and 100 000. */
const WHOLE = String.raw`\d*|\d{1,3}(?:,\d{2,3})*,\d{3}|\d{1,3}(?: \d{3})+|\d{1,2}(?: \d\d)+ \d{3}`;
const NUMBER = new RegExp(String.raw`^([+-]?) ?(${WHOLE})(?:\.(\d*))?$`);

/**
 * What was typed as "1.5", "" for nothing, undefined for what is no number. A
 * comma or a space counts only between thousands: 1,5 could be one and a half
 * or fifteen, and "1 5" is two numbers.
 */
export function parseNumber(typed: string): string | undefined {
  const text = tidied(typed).replace("\u2212", "-");
  if (text === "") return "";
  const parts = NUMBER.exec(text);
  if (!parts) return undefined;
  const [, sign, whole = "", rest = ""] = parts;
  if (whole === "" && rest === "") return undefined;
  const left = whole.replace(/[, ]/g, "").replace(/^0+(?=\d)/, "") || "0";
  const right = rest.replace(/0+$/, "");
  const number = right ? `${left}.${right}` : left;
  return sign === "-" && number !== "0" ? `-${number}` : number;
}

/**
 * "1.5" for 1½ and 1 1/2, which are not read: 11/2 is what is left of 1 1/2 when
 * a space gets lost. undefined for what is no such fraction, or never ends.
 */
export function fractionAsDecimal(typed: string): string | undefined {
  // NFKC makes "1⁄2" of ½; the space keeps 1½ apart from 11⁄2.
  const text = tidied(typed.replace(/[\u00bc-\u00be\u2150-\u215e]/g, " $&").normalize("NFKC"));
  const parts = /^(?:(\d{1,3}) +)?(\d{1,2})[/\u2044](\d{1,2})$/.exec(text);
  if (!parts) return undefined;
  const [top, bottom] = [Number(parts[2]), Number(parts[3])];
  const thousandths = (top * 1000) / bottom;
  if (top === 0 || top >= bottom || !Number.isInteger(thousandths)) return undefined;
  return parseNumber(`${parts[1] ?? 0}.${String(thousandths).padStart(3, "0")}`);
}

/** Both as whole numbers of the same small unit, however long they are. */
function scaled(a: string, b: string): [bigint, bigint] {
  const places = Math.max(...[a, b].map((n) => n.split(".")[1]?.length ?? 0));
  const whole = (n: string): bigint => {
    const [left = "0", right = ""] = n.split(".");
    return BigInt(left + right.padEnd(places, "0"));
  };
  return [whole(a), whole(b)];
}

export function isLess(a: string, b: string): boolean {
  const [x, y] = scaled(a, b);
  return x < y;
}

/** Whether a number is reached in steps from zero: 1.5 in steps of 0.5. */
export function isStep(number: string, step: string): boolean {
  const [x, y] = scaled(number, step);
  return y === 0n || x % y === 0n;
}
