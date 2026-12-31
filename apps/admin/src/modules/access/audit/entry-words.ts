import type { AuditEntry } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { formatDate } from "@qp/ui/foundation";

import { USES } from "~/lib/catalog/allowed";
import { countryName, countryNames } from "~/lib/catalog/countries";
import { c, criterionText, tableText } from "~/lib/catalog/text";
import { ayahText } from "~/lib/catalog/texts";
import { words as catalog } from "~/lib/catalog/words.en";
import { LOCALE, format } from "~/lib/i18n";

import { words } from "./messages.en";
import { POINTS_TO, type NameOf } from "./names";

const w = createTranslator(words);

/** What can be filtered by. */
export const ACTIONS = Object.keys(words.actions);

const known = (list: Record<string, string>, name: string): string =>
  Object.hasOwn(list, name) ? list[name]! : name;

/** In words; one that a later part of the API adds is shown as it is written there. */
export const actionOf = (action: string): string => known(words.actions, action);
export const keyOf = (key: string): string => known(words.keys, key);

/** The catalog keeps what each column was and what it is now. */
export interface Change {
  from: unknown;
  to: unknown;
}
export const isChange = (value: unknown): value is Change =>
  typeof value === "object" && value !== null && "from" in value && "to" in value;

export const isEmpty = (value: unknown): boolean =>
  value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);

/** What it is now, or what it was when the thing was removed. */
export const latestOf = ({ from, to }: Change): unknown => (isEmpty(to) ? from : to);

function valueOf({ changes }: AuditEntry, key: string): string | undefined {
  const value = changes?.[key];
  const one = isChange(value) ? latestOf(value) : value;
  return typeof one === "string" && one !== "" ? one : undefined;
}

/** What it was done to, by the name it has now, or had when it was deleted. */
export function subjectOf(entry: AuditEntry, nameOf: NameOf): string {
  if (entry.subject_name) return entry.subject_name;
  const type = entry.subject_type;
  if (type === "user") return w("goneUser");
  if (type === "group") return valueOf(entry, "name") ?? w("goneGroup");
  // Written once a day about all that end soon.
  if (type === "permission_record" && !entry.subject_id) return w("allEnding");
  if (type === "country_block") {
    const country = valueOf(entry, "country");
    const of = blockedOf(entry);
    const name = of && nameOf(of)?.name;
    if (!country) return w("subjects.country_block");
    return name ? w("blockOf", { country: countryName(country), name }) : countryName(country);
  }
  if (type === "text_finding") return questionOf(entry);
  const found = entry.subject_id ? nameOf(entry.subject_id)?.name : undefined;
  return (
    found ??
    valueOf(entry, "title") ??
    valueOf(entry, "name_english") ??
    valueOf(entry, "name") ??
    known(words.subjects, type)
  );
}

/** Where the thing itself is. A block has no page: it stands on that of its Source or Edition. */
export function hrefOf(entry: AuditEntry, nameOf: NameOf): string | undefined {
  if (!entry.subject_id) return undefined;
  if (entry.subject_type === "user") return `/users/${entry.subject_id}`;
  if (entry.subject_type === "group") return `/groups/${entry.subject_id}`;
  if (entry.subject_type === "text_finding") return questionHref(entry, nameOf);
  const id = entry.subject_type === "country_block" ? blockedOf(entry) : entry.subject_id;
  return id ? nameOf(id)?.href : undefined;
}

/** "2:255: Numbers, signs and brackets": the log keeps no name of a question. */
function questionOf(entry: AuditEntry): string {
  const { surah, ayah_from: ayah } = entry.changes ?? {};
  const kind = valueOf(entry, "kind");
  const question = kind ? known(catalog.texts.questions, kind) : w("subjects.text_finding");
  return typeof surah === "number" && typeof ayah === "number"
    ? w("questionAt", { ayah: ayahText(surah, ayah), question })
    : question;
}

/** The page of a question, for whoever may see its text. */
function questionHref(entry: AuditEntry, nameOf: NameOf): string | undefined {
  const text = valueOf(entry, "text_version_id");
  const home = text && nameOf(text)?.href;
  const kind = valueOf(entry, "kind");
  if (!home || !kind || !entry.subject_id) return undefined;
  const surah = entry.changes?.surah;
  const asked = new URLSearchParams({
    kind,
    ...(typeof surah === "number" ? { surah: String(surah) } : {}),
    finding: entry.subject_id,
  });
  return `${home}/questions/one?${asked.toString()}`;
}

const blockedOf = (entry: AuditEntry): string | undefined =>
  valueOf(entry, "source_id") ?? valueOf(entry, "edition_id");

/** The permission or the group that somebody or something got or lost, or the reason of a decision. */
export function detailOf(entry: AuditEntry): string {
  const { permission, group, group_id, group_name } = entry.changes ?? {};
  if (typeof permission === "string") return permission;
  if (group_id !== undefined) return typeof group_name === "string" ? group_name : w("goneGroup");
  return typeof group === "string" ? group : "";
}

/** Who it was. Whoever left keeps no name here (PRV-4). */
export function actorOf(entry: AuditEntry): string {
  if (entry.actor_kind === "cli") return w("cli");
  if (entry.actor_kind === "system") return w("system");
  return entry.actor_name || entry.actor_email || w("goneUser");
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** One value in words: a country by its name, a day as a day, another thing by what it is called. */
export function valueText(key: string, value: unknown, nameOf: NameOf): string {
  if (isEmpty(value)) return key === "valid_until" ? c("noEnd") : w("nothing");
  if (key === "countries" && Array.isArray(value)) return countryNames(value.map(String));
  if (key === "uses" && Array.isArray(value)) {
    return USES.filter((use) => value.includes(use))
      .map((use) => c(`uses.${use}`))
      .join(", ");
  }
  if (key === "criteria" && Array.isArray(value)) {
    return value.map((one) => criterionText(String(one))).join(" ");
  }
  if (key === "edition_ids" && Array.isArray(value)) {
    return value.map((id) => nameOf(String(id))?.name ?? w("subjects.edition")).join(", ");
  }
  if (Array.isArray(value)) {
    return value.map((one) => valueText(key === "choices" ? key : "", one, nameOf)).join(", ");
  }
  if (typeof value === "boolean") return value ? w("yes") : w("no");
  if (typeof value === "number") return key === "year" ? String(value) : format.number(value);
  if (typeof value !== "string") return JSON.stringify(value);
  if (key === "country") return countryName(value);
  if (key === "kind") return known({ ...catalog.kinds, ...catalog.texts.questions }, value);
  if (key === "state") {
    return known(
      { ...catalog.sourceStates, ...catalog.editionStates, ...catalog.texts.states },
      value,
    );
  }
  if (key === "answer") return known(catalog.texts.answers, value);
  if (key === "choice" || key === "choices") return known(catalog.texts.places, value);
  if (key === "verdict") return known(catalog.texts.verdicts, value);
  if (key === "format") return known(words.formats, value);
  if (key === "direction") return known(words.directions, value);
  if (POINTS_TO[key]) return nameOf(value)?.name ?? known(words.subjects, POINTS_TO[key]);
  if (DAY.test(value) || MOMENT.test(value)) return formatDate(value, LOCALE);
  return value;
}

/** What says nothing to a person, or what the entry says already: who it was, and when. */
const HIDDEN = new Set([
  "group_name",
  "decided_by",
  "decided_at",
  "created_by",
  "withdrawn_by",
  "withdrawn_at",
  "purge_asked_at",
  "purged_at",
  "document_key",
  "document_sha256",
  "document_type",
  "document_bytes",
  // They prove what a text was made of, to a program.
  "rules",
  "rows_sha256",
  "segments_sha256",
  "answer_sha256",
]);

const ORDER = Object.keys(words.keys);
/** As on the page of the thing, and not as the API happens to send it. What has no word comes last. */
const placeOf = (key: string): number => (ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length);

/** What was changed. What is only the name or the id of the thing beside it is left out. */
export const shownOf = ({ changes = {}, subject_type }: AuditEntry): [string, unknown][] =>
  Object.entries(changes)
    // On an Edition this is the name of its printing, on a text the Edition itself.
    .map(([key, value]): [string, unknown] => [
      key === "edition" && subject_type === "text_version" ? "of_edition" : key,
      value,
    ])
    .filter(([key]) => !HIDDEN.has(key) && !(key === "permission_id" && "permission" in changes))
    .toSorted(([a], [b]) => placeOf(a) - placeOf(b));

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What went when a Source was deleted for good: "Texts: 3 are deleted". */
export function purgedText(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject).map(({ table, effect, rows }) => {
    const count = format.number(Number(rows));
    const done =
      effect === "deleted" || effect === "disabled" || effect === "withdrawn"
        ? c(`effects.${effect}`, { count })
        : count;
    return `${tableText(String(table))}: ${done}`;
  });
}

/** The permissions that the system said would end soon. */
export const endingOf = (value: unknown): { id: string; source: string; days: number }[] =>
  Array.isArray(value)
    ? value.filter(isObject).map((one) => ({
        id: String(one.permission_record_id),
        source: String(one.source),
        days: Number(one.days_left),
      }))
    : [];
