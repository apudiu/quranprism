import type { JSX } from "@solidjs/web";
import { Show, createEffect, createSignal, createUniqueId } from "solid-js";

import {
  Button,
  IconButton,
  type ButtonSize,
  type ButtonVariant,
  type Icon,
} from "../foundation/Button";
import { ChevronDown } from "../icons";
import { useUi } from "../provider";
import { onDemand } from "./on-demand";

export interface MenuItem {
  /** For one whose label changes while the menu is open. */
  id?: string;
  label: string;
  icon?: Icon;
  onSelect?: () => void;
  /** Instead of onSelect: where it leads. */
  href?: string;
  disabled?: boolean;
  /** Takes something away for good. */
  danger?: boolean;
}

/** Which entry has the focus when it opens; none when a pointer opened it. */
export type MenuStart = "first" | "last" | "none";

/**
 * A button that opens a list of actions.
 *
 * The button is our own and stays the same one from the server's HTML on, so a
 * press is never lost and the focus never dropped. Kobalte draws the list.
 */
export function Menu(props: {
  label: string;
  items: MenuItem[];
  icon?: Icon;
  /** Shows the icon alone; the label is still read out. */
  iconOnly?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
}): JSX.Element {
  const ui = useUi();
  const id = createUniqueId();
  const [start, setStart] = createSignal<MenuStart | null>(null);
  const [live, getLive] = onDemand(() => import("./live/menu"));
  let button: HTMLButtonElement | undefined;

  const open = (from: MenuStart): void => {
    setStart(from);
    void getLive().then((part) => {
      if (!part) setStart(null);
    });
  };
  /** On a slow connection: the button says that something is coming. */
  const isLoading = (): boolean => start() !== null && !live();
  // Whoever went on to something else does not want it any more when it comes. That is
  // told by what they press: a sheet that just opened moves the focus by itself.
  createEffect(isLoading, (loading) => {
    if (!loading) return;
    const leave = (e: Event): void => {
      if (!button?.contains(e.target as Node)) setStart(null);
    };
    const tab = (e: KeyboardEvent): void => {
      if (e.key === "Tab") setStart(null);
    };
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("keydown", tab, true);
    return () => {
      document.removeEventListener("pointerdown", leave, true);
      document.removeEventListener("keydown", tab, true);
    };
  });
  createEffect(
    () => start() !== null,
    (open) => (open ? ui.onLayer?.() : undefined),
  );
  const trigger = {
    get busy() {
      return isLoading();
    },
    ref: (el: HTMLButtonElement) => (button = el),
    "aria-haspopup": "menu" as const,
    get "aria-expanded"() {
      return start() ? ("true" as const) : ("false" as const);
    },
    get "aria-controls"() {
      return start() ? id : undefined;
    },
    // detail is 0 when a key made the click.
    onClick: (e: MouseEvent) =>
      start() ? setStart(null) : open(e.detail === 0 ? "first" : "none"),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      open(e.key === "ArrowDown" ? "first" : "last");
    },
  };

  return (
    <>
      <Show
        when={props.iconOnly && props.icon}
        keyed
        fallback={
          <Button {...trigger} variant={props.variant} size={props.size} icon={props.icon}>
            {props.label}
            <ChevronDown class="-me-1 size-4" />
          </Button>
        }
      >
        {(icon) => <IconButton {...trigger} icon={icon} label={props.label} />}
      </Show>
      <Show when={live()} keyed>
        {({ MenuList }) => (
          <MenuList
            id={id}
            label={props.label}
            items={props.items}
            start={start()}
            anchor={() => button}
            onClose={() => setStart(null)}
          />
        )}
      </Show>
    </>
  );
}
