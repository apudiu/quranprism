import { Skeleton } from "@qp/ui/feedback";
import { Ellipsis } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { For, Repeat, Show } from "solid-js";

import { t } from "~/lib/i18n";
import type { useCurrent, useNavigation } from "~/lib/navigation";

const CELL =
  "relative flex h-14 min-w-0 @max-[17rem]/bar:flex-auto flex-col items-center justify-center gap-0.5 px-0.5 text-micro focus-visible:outline-offset-[-2px]";

/**
 * The bar at the bottom of a phone: at most four places, and More with the rest. Its five cells
 * never move. With large text each gets the room that its word needs. app.css gives its height to what stands above it.
 */
export function TabBar(props: {
  nav: ReturnType<typeof useNavigation>;
  current: ReturnType<typeof useCurrent>;
  isMoreOpen: boolean;
  onMore: () => void;
}): JSX.Element {
  return (
    <nav
      data-tab-bar=""
      aria-label={t("shell.navigation")}
      aria-busy={props.nav.isPending ? "true" : undefined}
      class="@container/bar fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div class="grid grid-cols-[repeat(5,minmax(0,1fr))] @max-[17rem]/bar:flex">
        <Show
          when={!props.nav.isPending}
          fallback={
            <Repeat count={4}>
              {() => (
                <div aria-hidden="true" class={CELL}>
                  <Skeleton class="size-5" />
                  <Skeleton class="h-3 w-10" />
                </div>
              )}
            </Repeat>
          }
        >
          <For each={props.nav.phone} keyed={(item) => item.href}>
            {(item) => {
              const isHere = () => props.current(item().href);
              return (
                <a
                  href={item().href}
                  aria-current={isHere()}
                  class={[CELL, isHere() ? "text-brand" : "text-ink-2"]}
                >
                  <Show when={item().icon} keyed>
                    {(Drawing) => <Drawing />}
                  </Show>
                  <span class="max-w-full truncate leading-normal">{t(item().labelKey)}</span>
                </a>
              );
            }}
          </For>
        </Show>
        {/* Without waiting for anything: signing out is in here. */}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={props.isMoreOpen ? "true" : "false"}
          class={[CELL, "col-start-5 row-start-1 text-ink-2"]}
          onClick={() => props.onMore()}
        >
          <Ellipsis />
          <span>{t("shell.more")}</span>
        </button>
      </div>
    </nav>
  );
}
