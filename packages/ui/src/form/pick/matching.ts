import { visible } from "../inputs/typed";
import type { Choice } from "./choice";

/** What is looked for, without what a person does not see or did not mean. */
export const tidy = (text: string): string =>
  visible(text).normalize("NFC").trim().replace(/\s+/g, " ");

/** Small or capital letters, and a Bangla letter typed in either of two ways. */
export const plain = (text: string): string => tidy(text).toLowerCase();

export function matching(choices: Choice[], text: string): Choice[] {
  const find = plain(text);
  return find
    ? choices.filter((c) => plain(`${c.label} ${c.detail ?? ""}`).includes(find))
    : choices;
}
