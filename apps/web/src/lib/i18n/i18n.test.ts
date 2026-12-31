import { afterEach, expect, it } from "vitest";

import { direction, format, loadTexts, locale, showLanguage } from "~/lib/i18n";
import { choose, chosenLanguage, keepLanguage, ours } from "~/lib/i18n/languages";
import { t } from "~/lib/i18n/t";
import { inLanguage, languageOf, withoutLanguage } from "~/lib/paths";

afterEach(() => showLanguage("en"));

it.each([
  // What was chosen counts most (LOC-4).
  ["bn", ["fr"], "bn"],
  // An old choice that is no language of ours.
  ["de", ["fr"], "fr"],
  [null, ["de", "fr-CA", "en"], "fr"],
  [null, ["zh-TW"], "zh-Hans"],
  [null, ["zh-Hans-CN"], "zh-Hans"],
  [null, ["fa-AF"], "fa"],
  // "fil" and "bns" only begin like one of ours.
  [null, ["fil", "bns"], "en"],
  [null, [], "en"],
])("chooses for %s and %j %s", (chosen, wanted, language) => {
  expect(choose(chosen, wanted)).toBe(language);
});

it("knows none for a language that is not ours", () => expect(ours("de-DE")).toBeUndefined());

it("remembers a choice, and lives without a place for it", () => {
  localStorage.clear();
  expect(chosenLanguage()).toBeNull();
  keepLanguage("fa");
  expect(chosenLanguage()).toBe("fa");
});

it.each([
  ["/fr", "fr", "/"],
  ["/zh-Hans/surah/2", "zh-Hans", "/surah/2"],
  ["/french", undefined, "/french"],
  ["/", undefined, "/"],
  ["/search", undefined, "/search"],
])("reads the address %s", (path, language, rest) => {
  expect(languageOf(path)).toBe(language);
  expect(withoutLanguage(path)).toBe(rest);
  if (language) expect(inLanguage(language as "fr", rest)).toBe(path);
});

it("goes over to another language once its texts are there", async () => {
  await loadTexts("en");
  expect(t("search.label")).toBe("Search");
  const going = showLanguage("fa");
  expect(locale()).toBe("en");
  await going;
  expect(locale()).toBe("fa");
  expect(direction()).toBe("rtl");
  expect(t("search.label")).toBe("جست‌وجو");
});

it("writes numbers and forms as the language does (LOC-10)", async () => {
  await loadTexts("en");
  expect(t.plural("errors.waitSeconds", 1)).toContain("1 second.");
  expect(t.plural("errors.waitSeconds", 2)).toContain("2 seconds.");
  await showLanguage("fr");
  // Nought is one of the singular in French.
  expect(t.plural("errors.waitSeconds", 0)).toContain("0 seconde.");
  await showLanguage("fa");
  expect(format.number(1234)).toBe("۱٬۲۳۴");
  expect(t.plural("errors.waitSeconds", 25)).toContain("۲۵");
  await showLanguage("bn");
  expect(format.number(1234)).toBe("১,২৩৪");
});
