// The catalog in words: for every page that shows a permission, a state or a country.
import type { PermissionRecordView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { formatDate } from "@qp/ui/foundation";

import { LOCALE, format } from "~/lib/i18n";

import { isNowhere, type Where } from "./allowed";
import { countryNames } from "./countries";
import { words } from "./words.en";

export const c = createTranslator(words);

/** So many countries are named one by one; more are counted, and the page of the permission names them. */
const NAMED = 3;

const day = (value: string): string => formatDate(value, LOCALE);

export function whereText(where: Where, isShort = false): string {
  if (isNowhere(where)) return c("noCountry");
  const list = where.isEverywhere ? where.except : where.countries;
  const named =
    isShort && list.length > NAMED
      ? c("someCountries", { count: format.number(list.length) })
      : countryNames(list);
  if (!where.isEverywhere) return named;
  return list.length > 0 ? c("everywhereExcept", { countries: named }) : c("everywhere");
}

/** "until 5 Dec 2026", or "without an end". */
export const untilText = (until: string | null): string =>
  until === null ? c("noEnd") : c("until", { day: day(until) });

/** "5 Dec 2025 to 4 Dec 2026", or "From 5 Dec 2025, without an end"; small where it stands inside a sentence. */
export const daysText = (from: string, until: string | null, isInText = false): string =>
  until === null
    ? c(isInText ? "openDaysInText" : "openDays", { day: day(from) })
    : c("fromUntil", { from: day(from), until: day(until) });

/** What of the Source it is for, without names. */
export function scopeText(
  record: Pick<PermissionRecordView, "whole_source" | "edition_ids">,
): string {
  if (record.whole_source) return c("wholeSource");
  const count = record.edition_ids.length;
  if (count === 0) return c("onlyReciters");
  return count === 1 ? c("oneEdition") : c("someEditions", { count: format.number(count) });
}

/** "Ends in 12 days" */
export const endsText = (days: number): string =>
  days <= 0
    ? c("endsToday")
    : days === 1
      ? c("endsTomorrow")
      : c("endsIn", { days: format.number(days) });

const known = (list: Record<string, string>, name: string): string | undefined =>
  Object.hasOwn(list, name) ? list[name] : undefined;

/** What was checked at the approval. One that a later version of the API asks is shown as it is called there. */
export const criterionText = (name: string): string => known(words.criteria, name) ?? name;

/** What a table holds. */
export const tableText = (table: string): string => known(words.tables, table) ?? c("otherTable");
