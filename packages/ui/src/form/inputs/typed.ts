/** What every typed or pasted value goes through before it is read. */

import { latinDigits } from "../../foundation/digits";

/** Comes along from a chat, a spreadsheet or a file name: joiners, marks of direction, soft hyphens. */
const INVISIBLE = /[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

export const visible = (text: string): string => text.replace(INVISIBLE, "");

/**
 * Without what cannot be seen, with Latin digits and one kind of space. A tab
 * stays one: it stands between two cells of a spreadsheet, not inside a value.
 */
export const tidied = (text: string): string =>
  latinDigits(visible(text))
    // The point and the comma of Persian and Arabic numbers.
    .replaceAll("\u066b", ".")
    .replaceAll("\u066c", ",")
    .replace(/[^\S\t]/g, " ")
    .trim();
