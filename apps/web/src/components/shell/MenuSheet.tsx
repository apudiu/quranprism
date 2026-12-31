import { Sheet } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { AccountEntries, SignedInAs } from "~/components/shell/AccountEntries";
import { NavLink } from "~/components/shell/NavLink";
import { t } from "~/lib/i18n/t";
import { mainPlaces, useCurrent } from "~/lib/navigation";
import { pathTo } from "~/lib/pages";

/**
 * What a phone does not have in the bar at its bottom, and on a tablet all places, since its header
 * has no room for them.
 */
export function MenuSheet(props: {
  open: boolean;
  /** The kind of screen, by the button that opened it. */
  on: "phone" | "tablet";
  onClose: () => void;
  /** Somebody went to another page, where the focus belongs now. */
  onGo: () => void;
}): JSX.Element {
  const current = useCurrent();
  return (
    <Sheet
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      title={t("shell.menu")}
    >
      <div
        class="-mx-3"
        onClick={(e) => {
          const link = e.target.closest("a");
          if (link) (link.hasAttribute("hreflang") ? props.onClose : props.onGo)();
        }}
      >
        <Show
          when={props.on === "phone"}
          fallback={
            <nav aria-label={t("shell.navigation")}>
              <ul class="space-y-0.5">
                <For each={mainPlaces()}>
                  {(place) => (
                    <li>
                      <NavLink
                        href={pathTo(place.path)}
                        icon={place.icon}
                        current={current(place.path)}
                      >
                        {t(place.name)}
                      </NavLink>
                    </li>
                  )}
                </For>
              </ul>
            </nav>
          }
        >
          <SignedInAs />
          <AccountEntries onSignedOut={() => props.onClose()} />
        </Show>
      </div>
    </Sheet>
  );
}
