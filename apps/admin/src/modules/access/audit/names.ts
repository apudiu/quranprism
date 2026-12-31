import {
  listEditions,
  listLanguages,
  listPermissionRecords,
  listSources,
  listTextVersions,
  listTranslators,
  type AuditEntry,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { createMemo } from "solid-js";

import { useMay } from "~/lib/account";
import { lastDayOf } from "~/lib/catalog/allowed";
import { daysText } from "~/lib/catalog/text";
import { versionName } from "~/lib/catalog/texts";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { words } from "./messages.en";

const w = createTranslator(words);

/** What the catalog has pages for. The log keeps only the id of each. */
export const KINDS = [
  "source",
  "permission_record",
  "language",
  "translator",
  "edition",
  "text_version",
] as const;
export type Kind = (typeof KINDS)[number];

export interface Named {
  id: string;
  name: string;
  /** Its page. */
  href: string;
}

const RIGHTS = {
  source: "source:view",
  permission_record: "source:view",
  language: "language:view",
  translator: "translator:view",
  edition: "translator:view",
  text_version: "translator:view",
} as const;

/** The columns that hold the id of another thing, and of which kind that is. */
export const POINTS_TO: Record<string, Kind> = {
  source_id: "source",
  edition_id: "edition",
  translator_id: "translator",
  language_id: "language",
  follows_id: "permission_record",
  text_version_id: "text_version",
};

const isKind = (type: string): type is Kind => (KINDS as readonly string[]).includes(type);

/** Every kind that these entries speak of, so that nothing else is asked for. */
function kindsIn(entries: readonly AuditEntry[]): Set<Kind> {
  const kinds = new Set<Kind>();
  for (const { subject_type, changes } of entries) {
    if (isKind(subject_type)) kinds.add(subject_type);
    for (const key of Object.keys(changes ?? {})) if (POINTS_TO[key]) kinds.add(POINTS_TO[key]);
  }
  return kinds;
}

/**
 * The names of the catalog, looked up there by whoever may see them. Without the right, or while
 * they load, or when they cannot be read, the log says what kind of thing it was.
 */
export function useNames(entries: () => readonly AuditEntry[], filtered: () => Kind | undefined) {
  const may = useMay();
  const wanted = createMemo(() => {
    const kinds = kindsIn(entries());
    const kind = filtered();
    if (kind) kinds.add(kind);
    // A permission is called by its Source.
    if (kinds.has("permission_record")) kinds.add("source");
    return kinds;
  });
  const isWanted = (kind: Kind): boolean => wanted().has(kind) && may(RIGHTS[kind]);

  const sources = useApiQuery<Named[]>(() => ({
    queryKey: ["sources", "names"],
    queryFn: async ({ signal }) =>
      (await allOf((offset) => listSources({ limit: LARGEST_PAGE, offset }, { signal }))).map(
        ({ id, name }) => ({ id, name, href: `/sources/${id}` }),
      ),
    enabled: isWanted("source"),
  }));
  const permissions = useApiQuery<(Named & { source: string })[]>(() => ({
    queryKey: ["permission-records", "names"],
    queryFn: async ({ signal }) => {
      const all = await allOf((offset) =>
        listPermissionRecords({ limit: LARGEST_PAGE, offset }, { signal }),
      );
      return all.map((one) => ({
        id: one.id,
        name: daysText(one.valid_from, lastDayOf(one, all), true),
        source: one.source_id,
        href: `/sources/${one.source_id}/permissions/${one.id}`,
      }));
    },
    enabled: isWanted("permission_record"),
  }));
  const languages = useApiQuery<Named[]>(() => ({
    queryKey: ["languages", "names"],
    queryFn: async ({ signal }) =>
      (await allOf((offset) => listLanguages({ limit: LARGEST_PAGE, offset }, { signal }))).map(
        ({ id, name_english }) => ({ id, name: name_english, href: "/languages" }),
      ),
    enabled: isWanted("language"),
  }));
  const translators = useApiQuery<Named[]>(() => ({
    queryKey: ["translators", "names"],
    queryFn: async ({ signal }) =>
      (await allOf((offset) => listTranslators({ limit: LARGEST_PAGE, offset }, { signal }))).map(
        ({ id, name }) => ({ id, name, href: `/translators/${id}` }),
      ),
    enabled: isWanted("translator"),
  }));
  const editions = useApiQuery<Named[]>(() => ({
    queryKey: ["editions", "names"],
    queryFn: async ({ signal }) =>
      (await allOf((offset) => listEditions({ limit: LARGEST_PAGE, offset }, { signal }))).map(
        ({ id, title }) => ({ id, name: title, href: `/editions/${id}` }),
      ),
    enabled: isWanted("edition"),
  }));

  const texts = useApiQuery<Named[]>(() => ({
    queryKey: ["text-versions", "names"],
    queryFn: async ({ signal }) =>
      (await allOf((offset) => listTextVersions({ limit: LARGEST_PAGE, offset }, { signal }))).map(
        (one) => ({
          id: one.id,
          name: w("textOf", { edition: one.edition_slug, version: versionName(one) }),
          href: `/texts/${one.id}`,
        }),
      ),
    enabled: isWanted("text_version"),
  }));

  const all = createMemo(() => {
    const names = new Map<string, Named>();
    const lists = [sources.data, languages.data, translators.data, editions.data, texts.data];
    for (const one of lists.flatMap((list) => list ?? [])) names.set(one.id, one);
    for (const { source, ...one } of permissions.data ?? []) {
      const of = names.get(source)?.name;
      names.set(one.id, {
        ...one,
        name: of ? w("permissionOf", { name: of, days: one.name }) : one.name,
      });
    }
    return names;
  });
  return (id: string): Named | undefined => all().get(id);
}

export type NameOf = ReturnType<typeof useNames>;
