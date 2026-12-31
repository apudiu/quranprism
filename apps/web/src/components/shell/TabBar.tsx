import { Ellipsis } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { t } from "~/lib/i18n/t";
import { mainPlaces, useCurrent } from "~/lib/navigation";
import { pathTo } from "~/lib/pages";

const CELL =
  "relative flex h-14 min-w-0 @max-[17rem]/bar:flex-auto flex-col items-center justify-center gap-0.5 px-0.5 text-micro focus-visible:outline-offset-[-2px]";

/**
 * The bar at the bottom of a phone: the main places, and More with the rest. Its cells never move.
 * With large text each gets the room that its word needs. app.css gives its height to what stands
 * above it.
 */
export function TabBar(props: { isMoreOpen: boolean; onMore: () => void }): JSX.Element {
  const current = useCurrent();
  return (
    <nav
      data-tab-bar=""
      aria-label={t("shell.navigation")}
      class="@container/bar fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div class="grid auto-cols-fr grid-flow-col @max-[17rem]/bar:flex">
        <For each={mainPlaces()}>
          {(place) => (
            <a
              href={pathTo(place.path)}
              aria-current={current(place.path)}
              class={[CELL, current(place.path) ? "text-brand" : "text-ink-2"]}
            >
              <Show when={place.icon} keyed>
                {(Drawing) => <Drawing />}
              </Show>
              <span class="max-w-full truncate leading-normal">{t(place.name)}</span>
            </a>
          )}
        </For>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={props.isMoreOpen ? "true" : "false"}
          class={[CELL, "text-ink-2 noscript:hidden"]}
          onClick={() => props.onMore()}
        >
          <Ellipsis />
          <span class="max-w-full truncate leading-normal">{t("shell.more")}</span>
        </button>
      </div>
    </nav>
  );
}
