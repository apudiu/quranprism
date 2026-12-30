import * as Kobalte from "@kobalte/core/select";
import type { JSX } from "@solidjs/web";
import { createMemo, onSettled, untrack } from "solid-js";

import { Check, ChevronDown } from "../../../icons";
import { POPUP } from "../../../overlay/live/popup";
import type { Choice } from "../choice";
import { LIST, ROW, RowText } from "./rows";

/** An option can have no value: "" is none that Kobalte takes. */
const keyOf = (choice: Choice): string => `=${choice.value}`;

export interface BoxProps {
  id: string | undefined;
  labelledBy: string | undefined;
  label: string | undefined;
  describedBy: string | undefined;
  isInvalid: boolean;
  isRequired: boolean;
  disabled: boolean;
  class: JSX.ClassValue;
  choices: Choice[];
  value: string;
  onChoose: (value: string) => void;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** The control it takes the place of was in use. */
  takesFocus: boolean;
  ref: (el: HTMLElement) => void;
  listRef: (el: HTMLElement) => void;
}

/** A few choices, without a search. */
export function SelectBox(props: BoxProps): JSX.Element {
  let button: HTMLElement | undefined;
  // Asked now: what it takes the place of is gone when this one is there.
  const takesFocus = untrack(() => props.takesFocus);
  const chosen = createMemo(() => props.choices.find((c) => c.value === props.value) ?? null);
  /** "Choose one" is no answer where one has to be given. */
  const offered = createMemo(() => props.choices.filter((c) => c.value || !props.isRequired));
  const none = (): string => props.choices.find((c) => !c.value)?.label ?? "";
  onSettled(() => {
    if (takesFocus) button?.focus({ preventScroll: true });
  });
  return (
    <Kobalte.Root<Choice>
      options={offered()}
      optionValue={keyOf}
      optionTextValue="label"
      optionDisabled={(choice) => choice.disabled ?? false}
      value={props.isRequired && !props.value ? null : chosen()}
      placeholder={none()}
      onChange={(choice) => {
        if (choice) props.onChoose(choice.value);
      }}
      open={props.isOpen}
      onOpenChange={props.onOpenChange}
      disallowEmptySelection
      disabled={props.disabled}
      validationState={props.isInvalid ? "invalid" : undefined}
      required={props.isRequired}
      placement="bottom-start"
      gutter={4}
      sameWidth
      itemComponent={(row) => (
        <Kobalte.Item item={row.item} class={[ROW, "data-selected:font-semibold"]}>
          <Kobalte.ItemLabel class="flex min-w-0 grow items-center gap-3">
            <RowText choice={row.item.rawValue} />
          </Kobalte.ItemLabel>
          <Kobalte.ItemIndicator class="shrink-0 text-brand">
            <Check class="size-4.5" />
          </Kobalte.ItemIndicator>
        </Kobalte.Item>
      )}
    >
      <Kobalte.Trigger
        id={props.id}
        ref={(el: HTMLElement) => {
          button = el;
          props.ref(el);
        }}
        aria-labelledby={props.labelledBy}
        aria-label={props.label}
        aria-describedby={props.describedBy}
        aria-invalid={props.isInvalid ? "true" : undefined}
        class={[props.class, "flex items-center gap-2 text-start"]}
      >
        <Kobalte.Value<Choice> class={["min-w-0 grow truncate", { "text-ink-3": !props.value }]}>
          {(state) => state.selectedOption()?.label}
        </Kobalte.Value>
        <ChevronDown class="size-4.5 shrink-0 text-ink-2" />
      </Kobalte.Trigger>
      <Kobalte.Portal>
        <Kobalte.Content class={POPUP} ref={props.listRef}>
          <Kobalte.Listbox class={LIST} />
        </Kobalte.Content>
      </Kobalte.Portal>
    </Kobalte.Root>
  );
}
