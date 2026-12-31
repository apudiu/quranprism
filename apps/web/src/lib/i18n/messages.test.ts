// Every dictionary says the same in every language, and in its forms.
import { expect, it } from "vitest";

import { LANGUAGES } from "~/lib/i18n/languages";

const files = import.meta.glob<object>("/src/**/messages.*.ts", { import: "texts", eager: true });
const areas = [...new Set(Object.keys(files).map((file) => file.replace(/\/messages\..*$/, "")))];
const FORMS = new Set(["zero", "one", "two", "few", "many", "other"]);

type Texts = { [key: string]: string | Texts };
const isPlural = (value: Texts): boolean => Object.keys(value).every((key) => FORMS.has(key));

/** "a.key" and its text. All forms of a plural are one key. */
function* entries(texts: Texts, path = ""): Generator<[string, string[], string[]?]> {
  for (const [key, value] of Object.entries(texts)) {
    if (typeof value === "string") yield [path + key, [value]];
    else if (isPlural(value)) {
      yield [path + key, Object.values(value) as string[], Object.keys(value)];
    } else yield* entries(value, `${path}${key}.`);
  }
}
const read = (area: string, language: string) =>
  new Map(
    [...entries(files[`${area}/messages.${language}.ts`] as Texts)].map(([key, texts, forms]) => [
      key,
      { texts, forms },
    ]),
  );
const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((match) => match[1]!).sort();
/** The forms that a language has for the numbers that we count. */
const formsOf = (language: string): string[] => {
  const rules = new Intl.PluralRules(language);
  return [...new Set(Array.from({ length: 1000 }, (_, n) => rules.select(n)))];
};

it("finds the dictionaries", () => {
  expect(areas).toContain("/src/lib/i18n");
  expect(areas).toContain("/src/server");
});

const pairs = areas.flatMap((area) => LANGUAGES.map((language) => [area, language] as const));
it.each(pairs)("%s says in %s what it says in English", (area, language) => {
  const english = read(area, "en");
  const here = read(area, language);
  expect([...here.keys()].sort()).toEqual([...english.keys()].sort());
  for (const [key, { texts, forms }] of here) {
    const wanted = placeholders(english.get(key)!.texts.at(-1)!);
    for (const text of texts) {
      expect(text.trim(), key).not.toBe("");
      expect(placeholders(text), key).toEqual(wanted);
    }
    expect(forms !== undefined, `${key} has forms`).toBe(english.get(key)!.forms !== undefined);
    if (forms) expect(forms, key).toEqual(expect.arrayContaining(formsOf(language)));
  }
});

it.each(pairs)("%s in %s has nothing left that was meant for us", (area, language) => {
  for (const [key, { texts }] of read(area, language)) {
    for (const text of texts) expect(text, key).not.toMatch(/TODO|FIXME|\?\?\?/);
  }
});
