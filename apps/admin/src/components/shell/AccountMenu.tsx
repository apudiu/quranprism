import { useMenu } from "@qp/app/menu";
import { Skeleton } from "@qp/ui/feedback";
import { ThemeSwitch } from "@qp/ui/foundation";
import { ChevronDown, CircleUser, ExternalLink, LogOut } from "@qp/ui/icons";
import { Popover } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { Show, createUniqueId } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { NavLink } from "~/components/shell/NavLinks";
import { useSignOut } from "~/components/shell/sign-out";
import { useMe } from "~/lib/account";
import { t } from "~/lib/i18n";
import { webApp } from "~/lib/paths";

/**
 * Who is signed in, and nothing to press: it stands where More was pressed. Each on one line, so
 * that it is as high before it is known.
 */
export function SignedInAs(): JSX.Element {
  const me = useMe();
  return (
    <div class="flex min-h-[calc(var(--tab-bar-height)-0.5rem)] flex-col justify-center leading-normal">
      <p dir="auto" class="truncate font-semibold">
        {me.data?.name}
      </p>
      <p class="truncate text-small text-ink-2">{me.data?.email}</p>
    </div>
  );
}

/** What somebody can do with their account, and the way out. */
export function AccountLinks(): JSX.Element {
  const signOut = useSignOut();
  return (
    <>
      <ul class="space-y-0.5">
        <Show when={webApp()}>
          {(web) => (
            <li>
              {/* The account itself is kept there: the name, the password, the data. */}
              <NavLink href={web()} icon={ExternalLink} current={undefined}>
                {t("shell.webApp")}
              </NavLink>
            </li>
          )}
        </Show>
        {/* It leaves the menu open: whoever tries one may want the next. */}
        <li>
          <ThemeSwitch row />
        </li>
        <li>
          <button
            type="button"
            class="flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-start text-ink-2 hover:bg-sunken hover:text-ink disabled:opacity-50 lg:min-h-9"
            disabled={signOut.isBusy()}
            onClick={signOut.press}
          >
            <LogOut />
            {t("shell.signOut")}
          </button>
        </li>
      </ul>
      <Show when={signOut.error()}>
        {(error) => (
          <div class="px-3 pt-2">
            <ErrorNotice message={t("shell.signOutFailed")} error={error()} />
          </div>
        )}
      </Show>
      <signOut.Question />
    </>
  );
}

/** The account in the bar at the top, from a tablet up. A phone has it under More. */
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
        aria-label={me.data ? t("shell.accountMenu", { email: me.data.email }) : t("shell.account")}
        class="hidden h-9 w-56 items-center gap-2 rounded-control px-2 text-start text-small text-ink-2 hover:bg-sunken hover:text-ink md:flex"
        onClick={() => (menu.isOpen() ? menu.close() : menu.open())}
      >
        <CircleUser />
        <span class="min-w-0 grow truncate">
          <Show when={me.data} fallback={<Skeleton class="w-32" />}>
            {me.data?.email}
          </Show>
        </span>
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
            if (e.target.closest("a")) menu.go();
          }}
        >
          <div class="px-3 pb-2">
            <p dir="auto" class="leading-normal font-semibold [overflow-wrap:anywhere]">
              {me.data?.name}
            </p>
            <p class="min-h-5 text-small [overflow-wrap:anywhere] text-ink-2">{me.data?.email}</p>
          </div>
          <AccountLinks />
        </div>
      </Popover>
    </>
  );
}
