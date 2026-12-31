// What stands in the menus. They bring it with the first sign of use (useBox).
import { ThemeSwitch } from "@qp/ui/foundation";
import { LogOut } from "@qp/ui/icons";
import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show, createSignal, createUniqueId, untrack } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { LanguageLinks } from "~/components/shell/LanguageLinks";
import { ENTRY, NavLink } from "~/components/shell/NavLink";
import { useMe } from "~/lib/account";
import { t } from "~/lib/i18n/t";
import { guestPlaces, ownPlaces, useCurrent, type Place } from "~/lib/navigation";
import { pathTo } from "~/lib/pages";
import { comesBack } from "~/lib/return-to";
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

function SignOut(props: { onDone: () => void }): JSX.Element {
  const { signOut } = useSession();
  const [isBusy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<unknown>();
  const press = async (): Promise<void> => {
    if (untrack(isBusy)) return;
    setBusy(true);
    setError(undefined);
    try {
      // Whether the server confirmed it stands in the frame then (EndedNotice).
      await signOut();
      props.onDone();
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
export function AccountEntries(props: { onSignedOut: () => void }): JSX.Element {
  const { state } = useSession();
  const current = useCurrent();
  const location = useLocation();
  // Whoever signs in or up from a page comes back to it.
  const addressOf = ({ path }: Place): string =>
    path === "/sign-in" || path === "/sign-up" ? comesBack(path, location) : pathTo(path);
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
                href={addressOf(place())}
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
            <SignOut onDone={props.onSignedOut} />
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
