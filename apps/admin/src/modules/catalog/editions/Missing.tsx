import type {
  CountryBlockView,
  EditionView,
  PermissionRecordView,
  SourceView,
} from "@qp/api-client";
import { ApiError } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { useMay } from "~/lib/account";
import { allowedNow, barrierOf, blockedIn, isNowhere } from "~/lib/catalog/allowed";

import { words } from "./messages.en";

const w = createTranslator(words);

export type Lack = keyof typeof words.missing;

/** What an answer needs that says whether an Edition can be published. */
export interface Ground {
  source: SourceView;
  records: readonly PermissionRecordView[];
  blocks: readonly CountryBlockView[];
  isTranslatorDisabled: boolean;
}

/** What is missing, by what the API asks for when somebody presses Publish (SRC-1, SRC-4). */
export function lacksOf(edition: EditionView, ground: Ground): Lack[] {
  const barrier = barrierOf(ground.source);
  if (barrier === "purging" || barrier === "purged") return ["purge"];
  const isCovered = ground.records.some(
    (one) =>
      one.status === "in_force" &&
      one.uses.includes("text_display") &&
      (one.whole_source || one.edition_ids.includes(edition.id)),
  );
  return [
    ...(barrier === undefined ? [] : (["source"] as const)),
    ...(isCovered ? [] : (["permission"] as const)),
    ...(ground.isTranslatorDisabled ? (["translator"] as const) : []),
  ];
}

/** Whether what allows its text leaves no country, because each one is blocked. */
export function isBlockedEverywhere(edition: EditionView, ground: Ground): boolean {
  const grants = allowedNow(ground.source, ground.records, {
    edition: edition.id,
    blocked: blockedIn(ground.blocks, { source: ground.source.id, edition: edition.id }),
  }).get("text_display");
  return grants !== undefined && grants.every((grant) => isNowhere(grant.where));
}

const LOCATIONS: Record<string, Lack> = {
  "source.approval": "source",
  "permission.text_display": "permission",
  "translator.enabled": "translator",
};

/** What the API found missing when it was asked to publish. */
export const lacksIn = (error: unknown): Lack[] =>
  error instanceof ApiError && error.code === "permission_missing"
    ? error.fields.flatMap(({ field }) => LOCATIONS[field] ?? [])
    : [];

/** What is missing, each with the way to where it is put right. */
export function Lacks(props: { lacks: readonly Lack[]; edition: EditionView }): JSX.Element {
  const may = useMay();
  const source = (): string => `/sources/${props.edition.source_id}`;
  const link = (lack: Lack): { href: string; label: string } =>
    lack === "translator"
      ? { href: `/translators/${props.edition.translator_id}`, label: w("goTranslator") }
      : lack !== "permission"
        ? { href: source(), label: w("goSource") }
        : may("source:update")
          ? {
              href: `${source()}/permissions/new?edition=${props.edition.id}`,
              label: w("goPermission"),
            }
          : { href: source(), label: w("goPermissions") };
  return (
    <ul class="mt-1 list-disc ps-5">
      <For each={props.lacks}>
        {(lack) => (
          <li>
            {w(`missing.${lack}`)}{" "}
            <Show when={link(lack)}>
              {(to) => (
                <AppLink href={to().href} inText>
                  {to().label}
                </AppLink>
              )}
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}
