import type { PermissionRecordView, SourceView } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { Badge, formatDate } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { PermissionState } from "~/components/catalog/State";
import { USES, lastDayOf, permissionStanding, whereOf } from "~/lib/catalog/allowed";
import { ENDS_SOON } from "~/lib/catalog/queries";
import { c, daysText, endsText, scopeText, whereText } from "~/lib/catalog/text";
import { LOCALE } from "~/lib/i18n";

import { words } from "./messages.en";

const w = createTranslator(words);

/**
 * All permissions a Source ever had, the newest first: what is in force today, and which one
 * follows which. Where a permission counts is as it was written down, without the blocks: they
 * can be lifted, and the answer above has them.
 */
export function History(props: {
  source: SourceView;
  records: readonly PermissionRecordView[];
}): JSX.Element {
  const find = (id: string | null): PermissionRecordView | undefined =>
    props.records.find((one) => one.id === id);
  return (
    <>
      <p class="max-w-prose text-ink-2">{w("permissionsIntro")}</p>
      <ol class="mt-3 border-t border-line">
        <For each={props.records} keyed={(record) => record.id}>
          {(record) => (
            <li class="border-b border-line py-2.5">
              <div class="flex flex-wrap items-baseline justify-between gap-x-4">
                <a
                  href={`/sources/${props.source.id}/permissions/${record().id}`}
                  class="touch-target font-semibold text-brand underline-offset-2 hover:underline"
                >
                  {daysText(record().valid_from, lastDayOf(record(), props.records))}
                </a>
                <span class="flex flex-wrap items-center gap-2">
                  <Show when={isEndingSoon(record()) && record().days_left !== null}>
                    <Badge tone="attn">{endsText(record().days_left ?? 0)}</Badge>
                  </Show>
                  <PermissionState standing={permissionStanding(record(), props.source)} />
                </span>
              </div>
              <p>
                {USES.filter((use) => record().uses.includes(use))
                  .map((use) => c(`usesShort.${use}`))
                  .join(", ")}
              </p>
              <p class="text-small text-ink-2">
                {scopeText(record())}, {whereText(whereOf(record(), []), true)}
              </p>
              <Show when={find(record().follows_id)}>
                {(before) => (
                  <p class="text-small text-ink-2">
                    {w("follows", {
                      days: daysText(before().valid_from, lastDayOf(before(), props.records), true),
                    })}
                  </p>
                )}
              </Show>
              <Show when={record().status !== "replaced" && find(record().followed_by_id)}>
                {(after) => (
                  <p class="text-small text-ink-2">
                    {w("followedOn", { day: formatDate(after().valid_from, LOCALE) })}
                  </p>
                )}
              </Show>
            </li>
          )}
        </For>
      </ol>
      <p class="mt-2 text-small text-ink-3">{c("utc")}</p>
    </>
  );
}

const isEndingSoon = ({ days_left }: PermissionRecordView): boolean =>
  days_left !== null && days_left <= ENDS_SOON;
