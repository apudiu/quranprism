import type { JSX } from "@solidjs/web";
import { Show, createEffect } from "solid-js";

import { Button } from "../foundation/Button";
import { useDataText } from "./settings";

/**
 * How many rows are ticked, and what can be done with them. It stays in sight at
 * the bottom. Its place is always kept, so nothing moves when it appears.
 */
export function SelectionBar(props: {
  count: number;
  /** How many rows could be ticked. */
  shown: number;
  canPickMore: boolean;
  /** Nothing can be done now with the rows that are shown. */
  isOff: boolean;
  onPickShown: () => void;
  onClear: () => void;
  children: JSX.Element;
}): JSX.Element {
  const words = useDataText();
  const isShown = (): boolean => props.count > 0;
  let bar: HTMLDivElement | undefined;
  let line: HTMLParagraphElement | undefined;
  createEffect(isShown, (shown) => {
    if (!shown && bar?.contains(document.activeElement)) line?.focus({ preventScroll: true });
  });
  return (
    <div
      ref={bar}
      data-selection-bar={isShown() ? "" : undefined}
      class={[
        "ends-before-sheet z-20 -mx-4 mt-2 flex print:hidden min-h-14 flex-wrap items-center gap-2 border-t px-4 py-2 md:mx-0 md:px-3",
        isShown() ? "above-tab-bar sticky border-line bg-surface" : "border-transparent",
      ]}
    >
      <p ref={line} role="status" tabindex="-1" class="figures font-semibold outline-none">
        {isShown() ? words.selected(props.count) : ""}
      </p>
      <Show when={isShown()}>
        <Show when={props.canPickMore}>
          <Button variant="quiet" size="small" onClick={() => props.onPickShown()}>
            {words.selectShown(props.shown)}
          </Button>
        </Show>
        <Button
          variant="quiet"
          size="small"
          onClick={() => {
            // Before the button goes, or the focus would be lost with it.
            line?.focus({ preventScroll: true });
            props.onClear();
          }}
        >
          {words.clearSelection}
        </Button>
      </Show>
      {/* A fieldset turns off every button in it, whatever the page puts there. */}
      <fieldset
        disabled={props.isOff}
        class={["ms-auto flex min-w-0 flex-wrap gap-2", { hidden: !isShown() }]}
      >
        {props.children}
      </fieldset>
    </div>
  );
}
