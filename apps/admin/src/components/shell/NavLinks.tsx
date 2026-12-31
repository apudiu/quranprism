import { Skeleton } from "@qp/ui/feedback";
import type { Icon } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { For, Show, createUniqueId } from "solid-js";

import { t } from "~/lib/i18n";
import { GROUP_LABEL, type Group } from "~/lib/navigation";

/** One place to go to: an icon and its name. */
export function NavLink(props: {
  href: string;
  icon?: Icon;
  current: "page" | "true" | undefined;
  children: string;
}): JSX.Element {
  return (
    <a
      href={props.href}
      aria-current={props.current}
      class={[
        // The ring inside: the box this scrolls in would cut it off.
        "flex min-h-11 items-center gap-3 rounded-control px-3 focus-visible:outline-offset-[-2px] lg:min-h-9",
        props.current
          ? "bg-brand-soft font-semibold text-ink"
          : "text-ink-2 hover:bg-sunken hover:text-ink",
      ]}
    >
      <Show when={props.icon} keyed>
        {(Drawing) => <Drawing class={props.current ? "text-brand" : undefined} />}
      </Show>
      <span class="min-w-0 grow">{props.children}</span>
    </a>
  );
}

/** The entries of the navigation in their groups. */
export function NavGroups(props: {
  groups: readonly Group[];
  current: (href: string) => "page" | "true" | undefined;
}): JSX.Element {
  return (
    <For each={props.groups} keyed={(group) => group.id}>
      {(group) => {
        const id = createUniqueId();
        return (
          <div class="mt-4 first:mt-0">
            <p id={id} class="px-3 pb-1 text-small text-ink-3">
              {t(GROUP_LABEL[group().id])}
            </p>
            <ul aria-labelledby={id} class="space-y-0.5">
              <For each={group().items} keyed={(item) => item.href}>
                {(item) => (
                  <li>
                    <NavLink
                      href={item().href}
                      icon={item().icon}
                      current={props.current(item().href)}
                    >
                      {t(item().labelKey)}
                    </NavLink>
                  </li>
                )}
              </For>
            </ul>
          </div>
        );
      }}
    </For>
  );
}

/** Where the entries will be. No name is guessed. */
export function NavSkeleton(): JSX.Element {
  return (
    <div aria-hidden="true" class="space-y-0.5">
      <For each={["w-24", "w-32", "w-20", "w-28"]}>
        {(width) => (
          <div class="flex min-h-11 items-center gap-3 px-3 lg:min-h-9">
            <Skeleton class="size-5 shrink-0" />
            <Skeleton class={width} />
          </div>
        )}
      </For>
    </div>
  );
}
