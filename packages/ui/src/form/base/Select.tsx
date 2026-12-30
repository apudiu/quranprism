import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, omit } from "solid-js";

import { useText } from "../../provider";
import type { Choice } from "../pick/choice";
import { NativePick } from "../pick/NativePick";
import { keepLines, tellNow, useForm } from "./context";
import { labelOf, withValue } from "./offered";

export type Option = Choice;

/**
 * One of a list that is all there, inside a Field. From 8 options on it can be
 * searched. For people, and for what the API has to be asked for, use a Combobox.
 *
 * Without a defaultValue nothing is chosen. For a new record that starts with the
 * first one, say so.
 *
 *   <Field name="kind" label={…}>{(c) => <Select {...c} options={…} />}</Field>
 */
export function Select(
  props: Omit<JSX.SelectHTMLAttributes<HTMLSelectElement>, "value" | "children"> & {
    options: Option[];
    defaultValue?: string | null;
    /** What the record calls its value, for when the options do not have it (any more). */
    defaultLabel?: string;
    /** Shown while nothing is chosen, and offers to choose nothing again. */
    placeholder?: string;
  },
): JSX.Element {
  const form = useForm();
  const text = useText();
  const rest = omit(
    props,
    "options",
    "defaultValue",
    "defaultLabel",
    "placeholder",
    "class",
    "onChange",
    "ref",
  );
  /** Chosen by hand: it stays, even if it is taken from the options meanwhile. */
  const [picked, setPicked] = createSignal<{ value: string; label: string }>();
  const start = (): string => props.defaultValue ?? "";
  tellNow(props, { words: () => labelOf(props) });
  const options = createMemo(() =>
    withValue(props.options, [
      props.placeholder !== undefined || !start()
        ? { value: "", label: props.placeholder ?? "" }
        : undefined,
      start()
        ? {
            value: start(),
            // While the options are loading it is not known either.
            label: props.defaultLabel ?? (props.options.length > 0 ? text.noLongerOffered : ""),
          }
        : undefined,
      picked(),
    ]),
  );
  let select: HTMLSelectElement | undefined;
  const now = createMemo(() => {
    form.version();
    options();
    return select?.value ?? start();
  });
  return (
    <NativePick
      {...rest}
      ref={(el) => (select = el)}
      class={props.class}
      options={options()}
      start={start()}
      now={now()}
      onChange={(e) => {
        const option = e.currentTarget.selectedOptions[0];
        if (option) setPicked({ value: option.value, label: option.label });
        if (typeof props.onChange === "function") props.onChange(e);
      }}
    />
  );
}

/** Several lines, inside a Field. */
export function TextArea(
  props: Omit<JSX.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "children">,
): JSX.Element {
  const rest = omit(props, "class", "ref");
  let area: HTMLTextAreaElement | undefined;
  keepLines(props as { name?: string; defaultValue?: unknown }, () => area);
  return (
    <textarea
      rows={3}
      {...rest}
      ref={[(el) => (area = el), props.ref]}
      class={[props.class, "field-sizing-content max-h-80 resize-y"]}
    />
  );
}
