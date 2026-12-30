import { Sheet } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { Show, createMemo } from "solid-js";

import { AccountLinks, SignedInAs } from "~/components/shell/AccountMenu";
import { NavGroups, NavSkeleton } from "~/components/shell/NavLinks";
import { t } from "~/lib/i18n";
import type { useCurrent, useNavigation } from "~/lib/navigation";

/**
 * The whole navigation where there is no room for the sidebar. On a phone it leaves out what the
 * bar at the bottom has, and holds the account as well.
 *
 * It comes up over that bar, and people press twice. So at its bottom, where More was, stands who
 * is signed in, at least as high as the bar: nothing that can be pressed gets there.
 */
export function MenuSheet(props: {
  open: boolean;
  /** The kind of screen, by the button that opened it. */
  on: "phone" | "tablet";
  onClose: () => void;
  /** Somebody went to another page, where the focus belongs now. */
  onGo: () => void;
  nav: ReturnType<typeof useNavigation>;
  current: ReturnType<typeof useCurrent>;
}): JSX.Element {
  const groups = createMemo(() => {
    if (props.on !== "phone") return props.nav.groups;
    const inBar = new Set(props.nav.phone.map((item) => item.href));
    return props.nav.groups
      .map((g) => ({ ...g, items: g.items.filter((item) => !inBar.has(item.href)) }))
      .filter((g) => g.items.length > 0);
  });
  const hasPlaces = (): boolean => props.nav.isPending || groups().length > 0;
  return (
    <Sheet
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      title={t("shell.menu")}
      footer={props.on === "phone" ? <SignedInAs /> : undefined}
    >
      <div
        class="-mx-3"
        onClick={(e) => {
          // Also for the page that is open already.
          if (e.target.closest("a")) props.onGo();
        }}
      >
        <Show when={hasPlaces()}>
          <nav aria-label={t("shell.navigation")}>
            <Show when={!props.nav.isPending} fallback={<NavSkeleton />}>
              <NavGroups groups={groups()} current={props.current} />
            </Show>
          </nav>
        </Show>
        <Show when={props.on === "phone"}>
          <div class={{ "mt-4 border-t border-line pt-4": hasPlaces() }}>
            <AccountLinks />
          </div>
        </Show>
      </div>
    </Sheet>
  );
}
