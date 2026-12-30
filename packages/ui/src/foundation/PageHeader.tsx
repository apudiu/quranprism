import type { JSX } from "@solidjs/web";
import { For, Show, createMemo } from "solid-js";

import { ArrowLeft, Ellipsis } from "../icons";
import { Menu, type MenuItem } from "../overlay/Menu";
import { useText } from "../provider";
import { Button, type ButtonVariant, type Icon } from "./Button";

/** Something the page as a whole can do. */
export interface PageAction {
  /** For one whose label changes: it keeps the focus. */
  id?: string;
  label: string;
  icon?: Icon;
  /** The first is primary and the rest secondary, unless this says otherwise. */
  variant?: ButtonVariant;
  onSelect?: () => void;
  /** Instead of onSelect: where it leads. */
  href?: string;
  busy?: boolean;
  disabled?: boolean;
  /** Always in the More menu, on the desktop too. */
  inMenu?: boolean;
}

/**
 * The top of a page: the way back, the heading, a line about it, and what can be
 * done. The most important action comes first.
 *
 * On the desktop the buttons stand beside the heading, in a line that has their
 * height before they are known. On the phone the first one is a bar at the
 * bottom, under the thumb, and the rest are in the More menu.
 */
export function PageHeader(props: {
  heading: string;
  back?: { href: string; label: string };
  /** A status, a date: what belongs to the heading. */
  meta?: JSX.Element;
  actions?: PageAction[];
  /** Page moves the focus here after a change of page. */
  headingRef?: (heading: HTMLHeadingElement) => void;
}): JSX.Element {
  const text = useText();
  // A memo: a list written in the markup is made anew each time it is read.
  const actions = createMemo(() => props.actions ?? []);
  const buttons = (): PageAction[] => actions().filter((a) => !a.inMenu);
  const hidden = (): PageAction[] => actions().filter((a) => a.inMenu);
  /** The primary one stands last, at the edge, where the eye ends. */
  const beside = (): PageAction[] => buttons().reverse();
  /** On the phone: all but the one in the bar at the bottom. */
  const behindMore = (): PageAction[] => [...buttons().slice(1), ...hidden()];
  const variant = (action: PageAction): ButtonVariant =>
    action.variant ?? (action.label === buttons()[0]?.label ? "primary" : "secondary");

  return (
    <header>
      <Show when={props.back}>
        {(back) => (
          <a
            href={back().href}
            class="touch-target mb-1 inline-flex items-center gap-1 text-small [overflow-wrap:anywhere] text-ink-2 hover:text-ink hover:underline"
          >
            <ArrowLeft class="size-4" />
            {back().label}
          </a>
        )}
      </Show>
      <div class="flex min-h-11 flex-wrap items-start gap-x-4 md:min-h-10 md:gap-y-2">
        {/* On a phone with large text the menu goes below, before a word breaks. One that is
            longer than the page breaks all the same: a minimum wins over a maximum, so the
            maximum has to be inside of it. */}
        <div class="min-w-min grow basis-0 md:min-w-0 md:basis-64">
          <div class="max-md:max-w-[calc(100vw-3rem)]">
            <h1
              ref={(el) => props.headingRef?.(el)}
              tabindex="-1"
              class="text-title leading-[1.4] break-words outline-none"
            >
              {/* Its own direction, but the edge of the page. */}
              <bdi>{props.heading}</bdi>
            </h1>
            <Show when={props.meta}>
              {(meta) => <div class="mt-1 text-small text-ink-2">{meta()}</div>}
            </Show>
          </div>
        </div>
        <div class="hidden flex-wrap items-center gap-2 md:flex">
          <Show when={hidden().length > 0}>
            <Menu label={text.more} items={menuItems(hidden())} />
          </Show>
          {/* By label, so that a button that becomes busy stays the same one. */}
          <For each={beside()} keyed={(action) => action.id ?? action.label}>
            {(action) => <ActionButton action={action()} variant={variant(action())} />}
          </For>
        </div>
        {/* Its place is kept, so that the heading does not wrap when it comes. */}
        <Show when={props.actions}>
          <div class="-me-2 ms-auto w-11 shrink-0 md:hidden">
            <Show when={behindMore().length > 0}>
              <Menu label={text.more} icon={Ellipsis} iconOnly items={menuItems(behindMore())} />
            </Show>
          </div>
        </Show>
      </div>
      <Show when={buttons()[0]}>
        {(first) => (
          <div
            data-page-bar=""
            class="above-tab-bar fixed inset-x-0 z-10 border-t border-line bg-surface px-4 py-2 md:hidden"
          >
            <ActionButton action={first()} variant={variant(first())} class="w-full" />
          </div>
        )}
      </Show>
    </header>
  );
}

function ActionButton(props: {
  action: PageAction;
  variant: ButtonVariant;
  class?: string;
}): JSX.Element {
  return (
    <Show
      when={props.action.href}
      fallback={
        <Button
          variant={props.variant}
          icon={props.action.icon}
          busy={props.action.busy}
          disabled={props.action.disabled}
          class={props.class}
          onClick={() => props.action.onSelect?.()}
        >
          {props.action.label}
        </Button>
      }
    >
      {(href) => (
        <Button href={href()} variant={props.variant} icon={props.action.icon} class={props.class}>
          {props.action.label}
        </Button>
      )}
    </Show>
  );
}

function menuItems(actions: PageAction[]): MenuItem[] {
  return actions.map((a) => ({
    id: a.id,
    label: a.label,
    icon: a.icon,
    href: a.href,
    onSelect: a.onSelect,
    disabled: a.disabled || a.busy,
    danger: a.variant === "danger",
  }));
}
