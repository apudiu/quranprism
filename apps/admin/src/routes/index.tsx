import { ErrorState, SkeletonLines } from "@qp/ui/feedback";
import { ChevronRight } from "@qp/ui/icons";
import { For, Show } from "solid-js";

import { Page } from "~/components/Page";
import { useMe } from "~/lib/account";
import { t } from "~/lib/i18n";
import { GROUP_LABEL, useNavigation } from "~/lib/navigation";

/** Everything this person can manage, with a sentence about each (ADM-15). */
export default function Start() {
  const nav = useNavigation();
  const me = useMe();
  return (
    <Page title={t("start.title")}>
      <Show when={me.error && !me.data}>
        <ErrorState error={me.error} onRetry={() => me.refetch()} />
      </Show>
      <Show when={nav.isPending}>
        <div aria-busy="true">
          <SkeletonLines count={4} class="h-11" />
        </div>
      </Show>
      <For each={nav.groups} keyed={(group) => group.id}>
        {(group) => (
          <section class="mt-8">
            <h2 class="text-heading">{t(GROUP_LABEL[group().id])}</h2>
            <ul class="mt-2 border-t border-line">
              <For each={group().items} keyed={(item) => item.href}>
                {(item) => (
                  <li class="border-b border-line">
                    <a
                      href={item().href}
                      class="flex min-h-12 items-center gap-3 py-2 hover:bg-sunken focus-visible:outline-offset-[-2px]"
                    >
                      <span class="min-w-0 grow">
                        <span class="block font-semibold">{t(item().labelKey)}</span>
                        <span class="block text-small text-ink-2">{t(item().hintKey)}</span>
                      </span>
                      <ChevronRight class="text-ink-3" />
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </section>
        )}
      </For>
    </Page>
  );
}
