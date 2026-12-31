import type { MessageKey, createTranslator } from "@qp/ui";

type Category = Intl.LDMLPluralRule;

/** A text for each plural form of a language: { one: "{{ count }} Surah", other: "…" }. */
type Plural<T extends string> = { other: T } & Partial<Record<Category, T>>;

/** A dictionary that says all that another one says, with the same placeholders. */
export type SameTexts<D> = {
  [K in keyof D]: D[K] extends string
    ? D[K]
    : D[K] extends { other: infer T extends string }
      ? Plural<T>
      : SameTexts<D[K]>;
};

/** The dotted keys that lead to a text. */
export type TextKey<D> = MessageKey<D>;

/** The dotted keys that lead to the plural forms of one. */
type PluralKey<D> = {
  [K in keyof D & string]: D[K] extends string
    ? never
    : D[K] extends { other: string }
      ? K
      : `${K}.${PluralKey<D[K]>}`;
}[keyof D & string];

type AnyDictionary = Parameters<typeof createTranslator>[0];

export type Translate<D> = (D extends AnyDictionary
  ? ReturnType<typeof createTranslator<D>>
  : never) & {
  /** The form for a count, which is `{{ count }}` in it as the language writes it. */
  plural: (group: PluralKey<D>, count: number, args?: Record<string, string>) => string;
};
