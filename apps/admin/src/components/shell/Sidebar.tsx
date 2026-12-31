import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { NavGroups, NavSkeleton } from "~/components/shell/NavLinks";
import { t } from "~/lib/i18n";
import type { useCurrent, useNavigation } from "~/lib/navigation";
import { HOME } from "~/lib/paths";

/** The name of the app, which is also the way home. */
export function Brand(): JSX.Element {
  return (
    <a
      href={HOME}
      class="flex h-11 w-full min-w-0 items-center rounded-control font-semibold lg:h-9"
    >
      <span class="truncate leading-normal">{t("shell.brand")}</span>
    </a>
  );
}

/** The navigation on a desktop. A tablet and a phone have MenuSheet. */
export function Sidebar(props: {
  nav: ReturnType<typeof useNavigation>;
  current: ReturnType<typeof useCurrent>;
}): JSX.Element {
  return (
    <aside class="fixed inset-y-0 start-0 hidden w-58 flex-col frame border-e border-line lg:flex">
      <div class="flex h-14 shrink-0 items-center px-6">
        <Brand />
      </div>
      <nav
        aria-label={t("shell.navigation")}
        aria-busy={props.nav.isPending ? "true" : undefined}
        class="min-h-0 grow overflow-y-auto overscroll-contain px-3 py-2"
      >
        <Show when={!props.nav.isPending} fallback={<NavSkeleton />}>
          <NavGroups groups={props.nav.groups} current={props.current} />
        </Show>
      </nav>
    </aside>
  );
}
