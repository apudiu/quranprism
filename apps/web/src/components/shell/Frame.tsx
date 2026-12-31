import { useKeyboard } from "@qp/app/keyboard";
import { toHeading, useMenu } from "@qp/app/menu";
import { IconButton } from "@qp/ui/foundation";
import { Menu } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { For, Show, createSignal } from "solid-js";

import { AccountMenu } from "~/components/shell/AccountMenu";
import { ConfirmNotice } from "~/components/shell/ConfirmNotice";
import { LanguageLinks } from "~/components/shell/LanguageLinks";
import { EndedNotice } from "~/components/shell/EndedNotice";
import { PageBoundary } from "~/components/shell/PageBoundary";
import { SearchBox } from "~/components/shell/SearchBox";
import { TabBar } from "~/components/shell/TabBar";
import { useBox } from "~/lib/box";
import { useChineseFont } from "~/lib/chinese";
import { t } from "~/lib/i18n/t";
import { useLanguageInStep } from "~/lib/language";
import { aboutPlaces, mainPlaces, useCurrent } from "~/lib/navigation";
import { pathTo } from "~/lib/pages";

/** As wide as the widest page, and in the middle of a wide screen. */
const COLUMN = "mx-auto w-full max-w-300";

/**
 * The frame around every page: a bar at the top, on a phone one at the bottom as well, and a footer.
 * Without a script everything in it that leads somewhere still does, and what needs one is gone.
 */
export function Frame(props: { children: JSX.Element }): JSX.Element {
  const current = useCurrent();
  const isTyping = useKeyboard();
  const menu = useMenu();
  const sheet = useBox(menu, () => import("~/components/shell/MenuSheet"));
  /** Which button opened it. */
  const [place, setPlace] = createSignal<"phone" | "tablet">("phone");
  const openMenu = (from: "phone" | "tablet"): void => {
    setPlace(from);
    menu.open();
  };
  useLanguageInStep();
  useChineseFont();

  return (
    <div class="flex min-h-dvh flex-col pb-(--tab-bar-height)" onFocusIn={toHeading}>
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
      <header class="cover border-b-2 border-gold">
        <div class={[COLUMN, "flex h-14 items-center gap-4 px-4 md:px-7"]}>
          <a href={pathTo("/")} class="touch-target font-semibold">
            {t("shell.brand")}
          </a>
          <nav aria-label={t("shell.navigation")} class="hidden lg:block">
            <ul class="flex gap-1">
              <For each={mainPlaces().filter((one) => one.path !== "/search")}>
                {(one) => (
                  <li>
                    <a
                      href={pathTo(one.path)}
                      aria-current={current(one.path)}
                      class={[
                        "flex h-9 items-center rounded-control px-3",
                        current(one.path)
                          ? "font-semibold text-ink"
                          : "text-ink-2 hover:bg-sunken hover:text-ink",
                      ]}
                    >
                      {t(one.name)}
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </nav>
          <SearchBox class="ms-auto hidden w-full max-w-80 md:block" />
          <AccountMenu />
          <div class="hidden md:block lg:hidden noscript:hidden">
            <IconButton
              icon={Menu}
              label={t("shell.menu")}
              aria-haspopup="dialog"
              aria-expanded={menu.isOpen() ? "true" : "false"}
              onClick={() => openMenu("tablet")}
            />
          </div>
        </div>
      </header>

      <div class={[COLUMN, "grow pt-6 md:pt-8"]}>
        <EndedNotice />
        <ConfirmNotice />
        <PageBoundary>{props.children}</PageBoundary>
      </div>

      <footer class="border-t border-line text-small text-ink-2">
        <div class={[COLUMN, "flex flex-wrap items-baseline gap-x-6 gap-y-2 px-4 py-6 md:px-7"]}>
          <p>{t("shell.promise")}</p>
          <For each={aboutPlaces()}>
            {(one) => (
              <a href={pathTo(one.path)} class="touch-target hover:text-ink hover:underline">
                {t(one.name)}
              </a>
            )}
          </For>
          <LanguageLinks
            class="flex flex-wrap gap-x-4 gap-y-2 md:ms-auto"
            linkClass="touch-target inline-block min-w-6 hover:text-ink hover:underline"
          />
        </div>
      </footer>

      <Show when={!isTyping()}>
        <TabBar isMoreOpen={menu.isOpen()} onMore={() => openMenu("phone")} />
      </Show>
      <Show when={sheet()} keyed>
        {({ MenuSheet }) => (
          <MenuSheet open={menu.isOpen()} on={place()} onClose={menu.close} onGo={menu.go} />
        )}
      </Show>
    </div>
  );
}
