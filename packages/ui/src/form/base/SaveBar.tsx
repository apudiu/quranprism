import type { JSX } from "@solidjs/web";
import { For, Show, createEffect, onSettled } from "solid-js";

import { Button } from "../../foundation/Button";
import { useText } from "../../provider";
import { useForm } from "./context";
import { ClashCount } from "./parts";

/**
 * For the end of a form that changes a record: it stays in sight at the bottom
 * once something was typed. Its place is always kept, so nothing moves when it
 * appears. A direct child of the Form: it sticks only inside what is around it.
 *
 * Its line of text is always there. It says what became of the form, and takes
 * the focus when the button that had it goes. In a form without FormErrors it
 * also says what went wrong and stands under no field.
 */
export function SaveBar(props: {
  /** The verb of this form, when Save is not it. */
  action?: string;
  /** For its place in a grid. */
  class?: string;
}): JSX.Element {
  const form = useForm();
  const text = useText();
  const isShown = (): boolean => form.isUnsaved() || form.isBusy;
  const errors = (): string[] => (form.hasSummary() ? [] : form.others().messages);
  const words = (): string => {
    if (isShown()) return form.waitsFor ?? text.unsaved;
    const outcome = form.outcome();
    return outcome === "saved" ? text.saved : outcome === "discarded" ? text.discarded : "";
  };
  let bar: HTMLDivElement | undefined;
  let line: HTMLParagraphElement | undefined;
  onSettled(() => form.addBar());
  createEffect(isShown, (shown) => {
    if (!shown && bar?.contains(document.activeElement)) line?.focus({ preventScroll: true });
  });

  return (
    <div
      ref={bar}
      data-save-bar={isShown() ? "" : undefined}
      class={[
        "z-20 -mx-4 mt-6 flex flex-wrap items-center gap-2 border-t px-4 py-2 md:mx-0",
        // Above the first action of the page, which stands in the same place on a phone.
        isShown() || errors().length > 0
          ? "above-tab-bar sticky border-line bg-surface"
          : "border-transparent",
        props.class,
      ]}
    >
      <Show when={errors().length > 0}>
        <div
          role="alert"
          class="basis-full pt-1 text-small font-medium [overflow-wrap:anywhere] text-danger"
        >
          <For each={errors()}>{(message) => <p>{message}</p>}</For>
        </div>
      </Show>
      <Show when={!form.hasSummary()}>
        <ClashCount class="basis-full pt-1 text-small text-attn" />
      </Show>
      <p
        ref={line}
        role="status"
        tabindex="-1"
        class="min-w-0 flex-1 text-small text-ink-2 outline-none"
      >
        {words()}
      </p>
      <Button
        variant="quiet"
        class={isShown() ? undefined : "invisible"}
        disabled={form.isBusy}
        onClick={() => form.discard()}
      >
        {text.discard}
      </Button>
      <Button
        type="submit"
        variant="primary"
        class={isShown() ? undefined : "invisible"}
        disabled={form.isBlocked}
        busy={form.isBusy}
      >
        {props.action ?? text.save}
      </Button>
    </div>
  );
}
