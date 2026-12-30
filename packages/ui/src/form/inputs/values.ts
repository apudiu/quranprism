/**
 * What a sent form holds, as the API takes it, and null for an empty field. The
 * form does not send a text that its input cannot read.
 */
const valueOf = (fields: FormData, name: string): string | null =>
  String(fields.get(name) ?? "") || null;

/** "2026-12-05" */
export const readDate = valueOf;

/** "21:30" */
export const readTime = valueOf;

/** "1.5" */
export const readNumber = valueOf;
