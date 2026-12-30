import type { JSX } from "@solidjs/web";

import { IconButton } from "../foundation/Button";
import { ChevronLeft, ChevronRight } from "../icons";

/** Back, where we are, and forward. A step that is not possible keeps the focus. */
export function Stepper(props: {
  label?: string;
  text: string;
  previous: string;
  next: string;
  isFirst?: boolean;
  isLast?: boolean;
  onPrevious: () => void;
  onNext: () => void;
  /** Instead of the text, which is then only read out: lists to choose it from. */
  children?: JSX.Element;
  class?: string;
}): JSX.Element {
  return (
    <div
      role={props.label ? "group" : undefined}
      aria-label={props.label}
      class={[props.class ?? "max-w-64", { "@container": !props.children }]}
    >
      <div class="flex items-center justify-between gap-1 @max-[12rem]:flex-wrap">
        <IconButton
          icon={ChevronLeft}
          label={props.previous}
          aria-disabled={props.isFirst ? "true" : undefined}
          class="aria-disabled:opacity-50"
          onClick={() => {
            if (!props.isFirst) props.onPrevious();
          }}
        />
        <p
          aria-live="polite"
          class={
            props.children
              ? "sr-only"
              : // Large text leaves no room for a month between the arrows.
                "min-w-0 text-center font-semibold @max-[12rem]:order-first @max-[12rem]:w-full"
          }
        >
          {props.text}
        </p>
        {props.children}
        <IconButton
          icon={ChevronRight}
          label={props.next}
          aria-disabled={props.isLast ? "true" : undefined}
          class="aria-disabled:opacity-50"
          onClick={() => {
            if (!props.isLast) props.onNext();
          }}
        />
      </div>
    </div>
  );
}
