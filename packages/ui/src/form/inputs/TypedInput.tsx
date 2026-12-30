import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, omit, untrack } from "solid-js";

import { tellNow, useForm } from "../base/context";
import { BARE, BOX, MEDIUM, SHORT } from "../base/parts";

/** What an input needs from its Field, and all an <input> takes. */
export type ControlProps = Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  "value" | "defaultValue" | "type" | "children" | "min" | "max" | "step" | "onBlur"
> & {
  /** What the API sent. When it changes, it shows in a field nobody typed in. */
  defaultValue?: string | null;
  /** The value each time it changes: "" when the field is empty, undefined when it cannot be read. */
  onRead?: (value: string | undefined) => void;
};

/**
 * A text field for something that has a value of its own: a date, a time, a
 * number. It holds what the person typed. When they leave it, what can be read
 * is written out in full, and what cannot stays exactly as it was typed. The
 * form gets the value, not the text.
 */
export function TypedInput(
  props: ControlProps & {
    /** "" for nothing, undefined for what it cannot read. */
    read: (text: string) => string | undefined;
    write: (value: string) => string;
    /** The value in a sentence, where it is written in another way than in the field. */
    inWords?: (value: string) => string;
    /**
     * What is wrong with a value, or with one that could not be read. What the
     * record holds is not held against the person who did not touch it.
     */
    problem: (value: string | undefined, isUntouched: boolean, typed: string) => string | undefined;
    /** For an answer longer than a number or a time: a date. */
    isMedium?: boolean;
    /** What stands after the text, such as a button. */
    end?: JSX.Element;
  },
): JSX.Element {
  const form = useForm();
  const rest = omit(
    props,
    "class",
    "defaultValue",
    "onRead",
    "read",
    "write",
    "inWords",
    "problem",
    "isMedium",
    "end",
    "ref",
  );
  let input: HTMLInputElement | undefined;
  const shown = (): string => (props.defaultValue ? props.write(props.defaultValue) : "");
  tellNow(props, {
    words: () => (props.defaultValue ? (props.inWords ?? props.write)(props.defaultValue) : ""),
  });
  /** What nobody touched is the record's, letter for letter: "09:00:00". */
  const isUntouched = (text: string): boolean => text !== "" && text === shown();
  const read = (text: string): string | undefined =>
    isUntouched(text) ? (props.defaultValue ?? "") : props.read(text);
  // The form says when the field may hold something else: typed, loaded, reset.
  const value = createMemo(() => {
    form.version();
    return read(input?.value ?? "");
  });
  createEffect(
    () => {
      // Two texts that cannot be read may be wrong in two ways.
      form.version();
      const typed = input?.value ?? "";
      return (
        props.problem(
          value(),
          untrack(() => isUntouched(typed)),
          typed,
        ) ?? ""
      );
    },
    (message) => input?.setCustomValidity(message),
  );
  createEffect(value, (now, before) => {
    if (before !== undefined || now !== "") untrack(() => props.onRead?.(now));
  });
  createEffect(
    () => props.name,
    (name) =>
      form.onRead((fields) => {
        const now = untrack(() => read(input?.value ?? ""));
        if (name && now !== undefined && fields.has(name)) fields.set(name, now);
      }),
  );

  return (
    <div class={[BOX, props.isMedium ? MEDIUM : SHORT]}>
      <input
        {...rest}
        ref={[(el) => (input = el), props.ref]}
        type="text"
        spellcheck="false"
        defaultValue={shown()}
        class={[BARE, "figures"]}
        onBlur={(e) => {
          const now = read(e.currentTarget.value);
          if (now) e.currentTarget.value = props.write(now);
        }}
      />
      {/* Read once: each reading makes it anew, and hydration finds only the first. */}
      {props.end}
    </div>
  );
}
