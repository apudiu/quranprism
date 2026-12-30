import type { JSX } from "@solidjs/web";
import { Show, omit, untrack } from "solid-js";

import { LoaderCircle } from "../icons";
import { useText } from "../provider";
import { Glyph, type Icon } from "./Glyph";

export type { Icon };

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
/** large is for the one button a page is about, such as "Clock in". */
export type ButtonSize = "normal" | "small" | "large";

const VARIANTS: Record<ButtonVariant, string> = {
  // Forced colours take the background away, and a border says that it is a button.
  primary:
    "bg-brand text-on-brand hover:bg-brand-hover pressed:bg-brand-press forced-colors:border",
  secondary: "border border-edge bg-surface text-ink hover:bg-sunken pressed:bg-press",
  quiet: "text-brand hover:bg-brand-soft pressed:bg-brand-soft-press",
  danger:
    "bg-danger-solid text-on-danger hover:bg-danger-hover pressed:bg-danger-press forced-colors:border",
};

/** Higher on the phone, where a thumb presses it. */
const SIZES: Record<ButtonSize, string> = {
  // With its border and 8 px it would be 42 high on the desktop, and one without a border 40.
  normal: "min-h-12 px-4 py-2 md:min-h-10 md:py-1.5",
  small: "min-h-11 px-3 py-1 text-small md:min-h-8",
  large: "min-h-14 px-6 py-3 text-heading",
};

/** The look alone, for the button of a Kobalte part. */
export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "normal") {
  return [
    "inline-flex items-center justify-center gap-2 rounded-control text-center font-semibold transition-colors",
    "disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default",
    VARIANTS[variant],
    SIZES[size],
  ];
}

interface Shared {
  /** At most one primary button per view. */
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: Icon;
  class?: string;
  children: JSX.Element;
}

export type ButtonProps = Shared &
  Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "class" | "children"> & {
    href?: undefined;
    /**
     * Something this button started is still running. It keeps its width and the
     * focus, and does nothing when it is pressed.
     */
    busy?: boolean;
  };

export type LinkButtonProps = Shared &
  Omit<JSX.AnchorHTMLAttributes<HTMLAnchorElement>, "class" | "children" | "href"> & {
    href: string;
    busy?: undefined;
  };

/** Does something; with href it goes somewhere, and is a link. */
export function Button(props: ButtonProps | LinkButtonProps): JSX.Element {
  // Which of the two it is does not change while it is on the page.
  return (
    <>
      {untrack(() => props.href !== undefined) ? (
        <LinkButton {...(props as LinkButtonProps)} />
      ) : (
        <PressButton {...(props as ButtonProps)} />
      )}
    </>
  );
}

function LinkButton(props: LinkButtonProps): JSX.Element {
  const rest = omit(props, "variant", "size", "icon", "class", "children", "busy");
  return (
    <a {...rest} class={[buttonClass(props.variant, props.size), props.class]}>
      <Glyph icon={props.icon} />
      {props.children}
    </a>
  );
}

function PressButton(props: ButtonProps): JSX.Element {
  const text = useText();
  const rest = omit(
    props,
    "variant",
    "size",
    "icon",
    "class",
    "children",
    "busy",
    "href",
    "onClick",
  );
  return (
    <button
      type="button"
      {...rest}
      class={[buttonClass(props.variant, props.size), "relative", props.class]}
      // Not disabled: that would drop the focus, and a keyboard would be lost.
      aria-disabled={props.busy ? "true" : props["aria-disabled"]}
      aria-busy={props.busy ? "true" : undefined}
      onClick={(e) => {
        if (props.busy) {
          e.preventDefault();
          return;
        }
        const press = props.onClick;
        if (typeof press === "function") press(e);
      }}
    >
      <span class={["inline-flex items-center justify-center gap-2", { "opacity-0": props.busy }]}>
        <Glyph icon={props.icon} />
        {props.children}
      </span>
      <Show when={props.busy}>
        <span class="absolute inset-0 flex items-center justify-center">
          <LoaderCircle class="animate-spin" />
          <span class="sr-only">{text.working}</span>
        </span>
      </Show>
    </button>
  );
}

/**
 * An icon without words: only for bell, close, more, previous and next, which
 * people know. Everything else has text.
 */
export function IconButton(
  props: Omit<ButtonProps, "children" | "icon" | "variant" | "size"> & {
    icon: Icon;
    /** What it does, for a screen reader and under the mouse. */
    label: string;
  },
): JSX.Element {
  const text = useText();
  const rest = omit(props, "icon", "label", "class", "busy", "href");
  return (
    <button
      type="button"
      title={props.label}
      {...rest}
      aria-label={props.label}
      aria-busy={props.busy ? "true" : undefined}
      class={[
        "inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-2 transition-colors hover:bg-sunken hover:text-ink pressed:bg-press pressed:text-ink md:size-9",
        "disabled:cursor-default disabled:opacity-50",
        props.class,
      ]}
    >
      <Show when={props.busy} fallback={<Glyph icon={props.icon} />}>
        <LoaderCircle class="animate-spin" />
        <span class="sr-only">{text.working}</span>
      </Show>
    </button>
  );
}
