import { useMenu } from "@qp/app/menu";
import { ChevronDown, CircleUser } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { Show, createUniqueId } from "solid-js";

import { useMe } from "~/lib/account";
import { useBox } from "~/lib/box";
import { t } from "~/lib/i18n/t";

/** At the end of the bar at the top, from a tablet up. A phone has it under More. */
export function AccountMenu(): JSX.Element {
  const me = useMe();
  const id = createUniqueId();
  const menu = useMenu();
  const box = useBox(menu, () => import("~/components/shell/AccountBox"));
  let button: HTMLButtonElement | undefined;
  return (
    <>
      <button
        ref={(el) => (button = el)}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={menu.isOpen() ? "true" : "false"}
        aria-controls={menu.isOpen() ? id : undefined}
        aria-label={me.data ? t("shell.accountMenu", { name: me.data.name }) : t("shell.account")}
        // Without a script it could do nothing; the languages are in the footer as well.
        class="hidden h-9 shrink-0 items-center gap-1 rounded-control px-2 text-ink-2 hover:bg-sunken hover:text-ink md:flex noscript:hidden"
        onClick={() => (menu.isOpen() ? menu.close() : menu.open())}
      >
        <CircleUser />
        <ChevronDown class="size-4" />
      </button>
      <Show when={box()} keyed>
        {({ AccountBox }) => (
          <AccountBox
            open={menu.isOpen()}
            id={id}
            button={() => button}
            onClose={menu.close}
            onGo={menu.go}
          />
        )}
      </Show>
    </>
  );
}
