import type { JSX } from "@solidjs/web";
import { For, Show, createMemo, onSettled } from "solid-js";

import { Note } from "../../feedback/Note";
import { useText } from "../../provider";
import { useForm } from "./context";

/**
 * The summary, first in every form. It says what stands under no field, such as
 * a rule that refused the whole, and lists the fields when two or more are
 * wrong. For a single field it stays away: the message is under it and the focus
 * in it.
 */
export function FormErrors(): JSX.Element {
  const form = useForm();
  const text = useText();
  const shown = createMemo(() => {
    const { fields, messages } = form.others();
    return messages.length > 0 || fields.length > 1 ? { fields, messages } : null;
  });
  let box: HTMLElement | undefined;
  onSettled(() => form.addSummary());

  return (
    <>
      {/* Not in the alert: each field has been read out by itself. */}
      <Show when={form.clashCount() > 1}>
        <Note tone="attn">{text.fieldsChanged(form.clashCount())}</Note>
      </Show>
      <Show when={shown()}>
        {(errors) => (
          <Note
            tone="danger"
            ref={(el) => {
              box = el;
              // On a phone the button that was pressed is a screen further down.
              requestAnimationFrame(() => box?.scrollIntoView?.({ block: "nearest" }));
            }}
            role="alert"
          >
            <Show when={errors().fields.length + errors().messages.length > 1}>
              <p class="font-semibold">
                {text.problems(errors().fields.length + errors().messages.length)}
              </p>
            </Show>
            <For each={errors().messages}>{(message) => <p>{message}</p>}</For>
            <Show when={errors().fields.length > 0}>
              <ul>
                <For each={errors().fields} keyed={(field) => field.name}>
                  {(field) => (
                    <li>
                      <button
                        type="button"
                        class="min-h-11 text-start underline underline-offset-2 md:min-h-7"
                        onClick={() => form.focus(field().name)}
                      >
                        {field().label}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Note>
        )}
      </Show>
    </>
  );
}
