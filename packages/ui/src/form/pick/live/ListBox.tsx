import type { JSX } from "@solidjs/web";
import { Show, createMemo, createSignal, createUniqueId, onSettled, untrack } from "solid-js";

import { useInputs } from "../../inputs/settings";
import { SEARCH_FROM, type Choice } from "../choice";
import { matching } from "../matching";
import type { PickProps } from "../NativePick";
import { SearchBox } from "./SearchBox";
import { SelectBox } from "./SelectBox";

/** Takes the place of a <select>: with a search or without one. */
export function ListBox(props: {
  pick: PickProps;
  /** The <select>. */
  field: HTMLSelectElement;
}): JSX.Element {
  const inputs = useInputs();
  const own = createUniqueId();
  const field = untrack(() => props.field);
  const label = field.labels[0];
  // Kobalte says what is chosen after the name, and has to know where that stands.
  if (label && !label.id) label.id = `${own}-label`;
  let control: HTMLElement | undefined;
  let list: HTMLElement | undefined;
  /** What this one takes the place of is in use: the <select>, or the other kind of list. */
  const isInUse = (): boolean => {
    const at = document.activeElement;
    return at === field || (at !== null && (at === control || list?.contains(at) === true));
  };
  onSettled(() => {
    // The form goes to the field that is wrong.
    const pass = (): void => control?.focus({ preventScroll: true });
    field.addEventListener("focus", pass);
    return () => field.removeEventListener("focus", pass);
  });
  const [isOpen, setOpen] = createSignal(false);
  const [find, setFind] = createSignal<string | null>(null);

  const offered = createMemo(() => props.pick.options.filter((c) => c.value || c.label));
  const none = createMemo(() => offered().find((c) => c.value === ""));
  const isRequired = (): boolean => props.pick.required === true;
  const mayBeNone = (): boolean => none() !== undefined && !isRequired();
  const all = createMemo(() => offered().filter((c) => c.value));
  const chosen = createMemo(() => all().filter((c) => c.value === props.pick.now));
  const shown = createMemo((): Choice[] => matching(all(), find() ?? ""));
  /** While a list is open it stays the one it is, also when more to choose from arrives. */
  const isLong = createMemo<boolean>((was) =>
    was !== undefined && isOpen() ? was : all().length >= SEARCH_FROM,
  );
  const close = (): void => {
    setOpen(false);
    setFind(null);
  };
  const onOpenChange = (open: boolean): void => {
    if (!open) close();
    // Also when it is a fieldset around it that is off: Kobalte does not see that.
    else if (!field.matches(":disabled")) setOpen(true);
  };
  const choose = (value: string): void => {
    if (field.value === value) return;
    field.value = value;
    field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const box = {
    get id() {
      return props.pick.id as string | undefined;
    },
    get describedBy() {
      return props.pick["aria-describedby"] as string | undefined;
    },
    get isInvalid() {
      return props.pick["aria-invalid"] === "true";
    },
    get isRequired() {
      return isRequired();
    },
    get disabled() {
      return props.pick.disabled === true;
    },
    ref: (el: HTMLElement): void => {
      control = el;
    },
  };
  return (
    <Show
      when={isLong()}
      fallback={
        <SelectBox
          {...box}
          labelledBy={label?.id}
          label={props.pick["aria-label"] as string | undefined}
          class={props.pick.class}
          choices={offered()}
          value={props.pick.now}
          onChoose={choose}
          isOpen={isOpen()}
          onOpenChange={onOpenChange}
          takesFocus={isInUse()}
          listRef={(el) => {
            list = el;
          }}
        />
      }
    >
      <SearchBox
        {...box}
        label={(props.pick["aria-label"] as string | undefined) ?? label?.textContent ?? ""}
        ariaLabel={props.pick["aria-label"] as string | undefined}
        placeholder={none()?.label}
        shown={shown()}
        chosen={chosen()}
        isOpen={isOpen()}
        onOpenChange={onOpenChange}
        find={find()}
        onText={(text) => {
          setFind(text);
          // An emptied field is an answer, where none may be given.
          if (text === "" && mayBeNone()) choose("");
        }}
        onChoose={([choice]) => {
          if (choice) choose(choice.value);
          close();
        }}
        onClearText={() => setFind(null)}
        onClear={
          mayBeNone()
            ? () => {
                choose("");
                close();
              }
            : undefined
        }
        marksFirst
        onBlur={close}
        note={shown().length === 0 ? inputs.text.noMatches : undefined}
        hasFocus={isInUse()}
      />
    </Show>
  );
}
