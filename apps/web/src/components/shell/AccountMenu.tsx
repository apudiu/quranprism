import { ThemeSwitch } from "@qp/ui/foundation";
import { ChevronDown, CircleUser, LogOut } from "@qp/ui/icons";
import { Popover } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, Show, createSignal, createUniqueId, untrack } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { LanguageLinks } from "~/components/shell/LanguageLinks";
import { ENTRY, NavLink } from "~/components/shell/NavLink";
import { useMe } from "~/lib/account";
import { t } from "~/lib/i18n/t";
import { useMenu } from "~/lib/menu";
import { guestPlaces, ownPlaces, useCurrent, type Place } from "~/lib/navigation";
import { pathTo } from "~/lib/pages";
import { useSession } from "~/lib/session";

/** Who is signed in. A guest is told nothing: nobody has to be (LSN-1). */
export function SignedInAs(): JSX.Element {
  const me = useMe();
  return (
    <Show when={me.data}>
      {(person) => (
        <div class="px-3 pb-2">
          <p dir="auto" class="leading-normal font-semibold wrap-anywhere">
            {person().name}
          </p>
          <p class="text-small wrap-anywhere text-ink-2">{person().email}</p>
        </div>
      )}
    </Show>
  );
}

function SignOut(): JSX.Element {
  const { signOut } = useSession();
  const [isBusy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<unknown>();
  const press = async (): Promise<void> => {
    if (untrack(isBusy)) return;
    setBusy(true);
    setError(undefined);
    try {
      await signOut();
    } catch (why) {
      setError(why);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        class={[ENTRY, "text-ink-2 hover:bg-sunken hover:text-ink disabled:opacity-50"]}
        disabled={isBusy()}
        onClick={() => void press()}
      >
        <LogOut />
        {t("shell.signOut")}
      </button>
      <Show when={error()}>
        {(why) => (
          <div class="px-3 pt-2">
            <ErrorNotice message={t("shell.signOutFailed")} error={why()} />
          </div>
        )}
      </Show>
    </>
  );
}

/** What belongs to whoever is here, signed in or not: their pages, the language and the theme. */
export function AccountEntries(): JSX.Element {
  const { state } = useSession();
  const current = useCurrent();
  const isIn = (): boolean => state() === "signed-in";
  const places = (): Place[] => (isIn() ? ownPlaces() : [...guestPlaces(), ...ownPlaces()]);
  const languages = createUniqueId();
  return (
    <>
      <ul class="space-y-0.5">
        <For each={places()} keyed={(place) => place.path}>
          {(place) => (
            <li>
              <NavLink
                href={pathTo(place().path)}
                icon={place().icon}
                current={current(place().path)}
              >
                {t(place().name)}
              </NavLink>
            </li>
          )}
        </For>
        {/* It leaves the menu open: whoever tries one may want the next. */}
        <li>
          <ThemeSwitch row />
        </li>
        <Show when={isIn()}>
          <li>
            <SignOut />
          </li>
        </Show>
      </ul>
      <p id={languages} class="mt-4 px-3 pb-1 text-small text-ink-3">
        {t("shell.language")}
      </p>
      <LanguageLinks
        class="space-y-0.5"
        linkClass={`${ENTRY} text-ink-2 hover:bg-sunken hover:text-ink`}
      />
    </>
  );
}

/** At the end of the bar at the top, from a tablet up. A phone has it under More. */
export function AccountMenu(): JSX.Element {
  const me = useMe();
  const id = createUniqueId();
  const menu = useMenu();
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
      <Popover
        open={menu.isOpen()}
        onOpenChange={(open) => {
          if (!open) menu.close();
        }}
        anchor={() => button}
        label={t("shell.account")}
        id={id}
      >
        <div
          class="w-64"
          onClick={(e) => {
            const link = e.target.closest("a");
            // A language stays on this page, and so does the focus.
            if (link) (link.hasAttribute("hreflang") ? menu.close : menu.go)();
          }}
        >
          <SignedInAs />
          <AccountEntries />
        </div>
      </Popover>
    </>
  );
}
