import { useKeyboard } from "@qp/app/keyboard";
import { toHeading, useMenu } from "@qp/app/menu";
import { IconButton } from "@qp/ui/foundation";
import { Menu } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { Show, createSignal } from "solid-js";

import { AccountMenu } from "~/components/shell/AccountMenu";
import { MenuSheet } from "~/components/shell/MenuSheet";
import { NotStaff } from "~/components/shell/NotStaff";
import { PageBoundary } from "~/components/shell/PageBoundary";
import { ShellNotice } from "~/components/shell/ShellNotice";
import { Brand, Sidebar } from "~/components/shell/Sidebar";
import { TabBar } from "~/components/shell/TabBar";
import { t } from "~/lib/i18n";
import { useCurrent, useNavigation } from "~/lib/navigation";

/**
 * The frame around every page of somebody who is signed in: a sidebar on a desktop, a menu on a
 * tablet, and a bar at the bottom of a phone. The navigation is what the registry of the modules
 * and the permissions of the person have in common (ADM-15); nothing here names a module.
 *
 * What the API fills in goes to places that have their size, so nothing moves when it comes.
 */
export function AppShell(props: { children: JSX.Element }): JSX.Element {
  const nav = useNavigation();
  const current = useCurrent();
  const isTyping = useKeyboard();
  const menu = useMenu();
  /** Which button opened it. */
  const [place, setPlace] = createSignal<"phone" | "tablet">("phone");
  const openMenu = (from: "phone" | "tablet"): void => {
    setPlace(from);
    menu.open();
  };

  return (
    <div class="min-h-dvh pb-(--tab-bar-height) lg:ps-58" onFocusIn={toHeading}>
      <a
        href="#main"
        class="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-30 focus:rounded-control focus:bg-raised focus:p-3 focus:font-semibold focus:shadow-popup"
        onClick={(e) => {
          // The router would only scroll there.
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        {t("shell.skipToContent")}
      </a>
      <Sidebar nav={nav} current={current} />
      <header class="flex h-14 items-center gap-2 border-b border-line bg-surface ps-4 pe-2 md:px-7 lg:sticky lg:top-0 lg:z-20 lg:bg-page">
        <div class="min-w-0 grow">
          <div class="lg:hidden">
            <Brand />
          </div>
        </div>
        <AccountMenu />
        <div class="hidden md:block lg:hidden">
          <IconButton
            icon={Menu}
            label={t("shell.menu")}
            aria-haspopup="dialog"
            aria-expanded={menu.isOpen() ? "true" : "false"}
            onClick={() => openMenu("tablet")}
          />
        </div>
      </header>

      <ShellNotice />
      <PageBoundary>
        <Show when={nav.isEmpty} fallback={props.children}>
          <NotStaff />
        </Show>
      </PageBoundary>

      <Show when={!isTyping()}>
        <TabBar
          nav={nav}
          current={current}
          isMoreOpen={menu.isOpen()}
          onMore={() => openMenu("phone")}
        />
      </Show>
      <MenuSheet
        open={menu.isOpen()}
        on={place()}
        onClose={menu.close}
        onGo={menu.go}
        nav={nav}
        current={current}
      />
    </div>
  );
}
