import type { PermissionRecordView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { Definition, DefinitionList } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { USES, whereOf } from "~/lib/catalog/allowed";
import { c, daysText, scopeText, whereText } from "~/lib/catalog/text";

import { words } from "./messages.en";

const w = createTranslator(words);

/** What a permission says, saved or about to be. */
export type TermsOf = Pick<
  PermissionRecordView,
  | "uses"
  | "whole_source"
  | "edition_ids"
  | "worldwide"
  | "countries"
  | "valid_from"
  | "valid_until"
  | "only_while_text_is_latest"
  | "credit"
  | "update_duties"
>;

/**
 * A permission in full, in the order of the form: what we may do, for what, where, and until when.
 * The same words before it is saved and after, so that they can be compared with the document.
 */
export function Terms(props: {
  terms: TermsOf;
  /** The names of its Editions; undefined when this person may not see them. */
  names: ReadonlyMap<string, string> | undefined;
  document: JSX.Element;
}): JSX.Element {
  const editions = (): string[] | undefined => {
    const { names } = props;
    return names && props.terms.edition_ids.map((id) => names.get(id) ?? id);
  };
  return (
    <DefinitionList>
      <Definition label={w("document")}>{props.document}</Definition>
      <Definition label={w("uses")}>
        <ul class="grid gap-1.5">
          <For each={USES.filter((use) => props.terms.uses.includes(use))}>
            {(use) => (
              <li>
                <span class="block font-semibold">{c(`uses.${use}`)}</span>
                <span class="block text-small text-ink-2">{c(`usesMean.${use}`)}</span>
              </li>
            )}
          </For>
        </ul>
      </Definition>
      <Definition label={w("forWhat")}>
        <Show
          when={!props.terms.whole_source && editions()?.length ? editions() : undefined}
          fallback={scopeText(props.terms)}
        >
          {(list) => (
            <ul>
              <For each={list()}>
                {(name) => (
                  <li>
                    <bdi>{name}</bdi>
                  </li>
                )}
              </For>
            </ul>
          )}
        </Show>
      </Definition>
      <Definition label={w("where")}>{whereText(whereOf(props.terms, []))}</Definition>
      <Definition label={w("days")}>
        {daysText(props.terms.valid_from, props.terms.valid_until)}
        <span class="block text-small text-ink-3">{c("utc")}</span>
      </Definition>
      <Definition label={w("latest")}>
        {props.terms.only_while_text_is_latest ? w("latestYes") : w("latestNo")}
      </Definition>
      <Definition label={w("credit")}>
        <span dir="auto" class="block whitespace-pre-line">
          {props.terms.credit}
        </span>
      </Definition>
      <Definition label={w("duties")}>
        <Show
          when={props.terms.update_duties}
          fallback={<span class="text-ink-2">{w("noDuties")}</span>}
        >
          <span dir="auto" class="block whitespace-pre-line">
            {props.terms.update_duties}
          </span>
        </Show>
      </Definition>
    </DefinitionList>
  );
}
