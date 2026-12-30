import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, onSettled, untrack } from "solid-js";

import { useInputs } from "../../inputs/settings";
import type { SeveralProps } from "../../inputs/SelectSeveral";
import type { Choice } from "../choice";
import { matching } from "../matching";
import { SearchBox } from "./SearchBox";

/** The list of a SelectSeveral. */
export function SeveralBox(props: {
  several: SeveralProps;
  chosen: Choice[];
  /** The <select> that the form reads. */
  field: HTMLSelectElement;
}): JSX.Element {
  const inputs = useInputs();
  const field = untrack(() => props.field);
  let input: HTMLElement | undefined;
  onSettled(() => {
    // The form goes to the field that is wrong.
    const pass = (): void => input?.focus({ preventScroll: true });
    field.addEventListener("focus", pass);
    return () => field.removeEventListener("focus", pass);
  });
  const [isOpen, setOpen] = createSignal(false);
  const [find, setFind] = createSignal<string | null>(null);
  const shown = createMemo(() => matching(props.several.options, find() ?? ""));
  const close = (): void => {
    setOpen(false);
    setFind(null);
  };
  const choose = (choices: Choice[]): void => {
    const wanted = choices.map((c) => c.value);
    const fixed = props.several.options.filter((o) => o.disabled).map((o) => o.value);
    for (const option of field.options) {
      if (!fixed.includes(option.value)) option.selected = wanted.includes(option.value);
    }
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    props.several.onPick?.([...field.selectedOptions].map((option) => option.value));
  };
  return (
    <SearchBox
      id={props.several.id}
      label={props.several.label}
      describedBy={props.several["aria-describedby"]}
      isInvalid={props.several["aria-invalid"] === "true"}
      isRequired={props.several.required === true}
      disabled={props.several.disabled === true}
      placeholder={props.several.placeholder}
      isMany
      count={props.several.options.length}
      shown={shown()}
      chosen={props.chosen}
      isOpen={isOpen()}
      onOpenChange={(open) => (open ? setOpen(true) : close())}
      find={find()}
      onText={setFind}
      onClearText={() => setFind(null)}
      onClear={props.several.required ? undefined : () => choose([])}
      // What is looked for stays: more than one of those found may be meant.
      onChoose={choose}
      note={shown().length === 0 ? inputs.text.noMatches : undefined}
      marksFirst
      onBlur={close}
      hasFocus={document.activeElement === field}
      ref={(el) => {
        input = el;
      }}
    />
  );
}
