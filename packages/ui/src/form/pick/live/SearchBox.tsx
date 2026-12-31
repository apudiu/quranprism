import * as Kobalte from "@kobalte/core/combobox";
import type { JSX } from "@solidjs/web";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  onSettled,
  untrack,
} from "solid-js";
import { Virtualizer, type VirtualizerHandle } from "virtua/solid";

import { Avatar } from "../../../foundation/Avatar";
import { Button } from "../../../foundation/Button";
import { Check, ChevronDown, Plus, X } from "../../../icons";
import { POPUP } from "../../../overlay/live/popup";
import { BARE, BOX } from "../../base/parts";
import { useInputs } from "../../inputs/settings";
import type { Choice } from "../choice";
import { LIST, ROW, RowText } from "./rows";

/** A choice, or the row that makes a new one of the text. */
type Row = Choice & { isAdd?: boolean };

const keyOf = (row: Row): string => (row.isAdd ? "+" : `=${row.value}`);
/** From so many on only the rows that can be seen are drawn: 418 time zones took seconds. */
const LONG = 40;
/** So long after the last letter it is said how many there are: with each letter it would talk over them. */
const SAY_AFTER = 500;

const isSame = (a: readonly Choice[], b: readonly Choice[]): boolean =>
  a.length === b.length && a.every((one, i) => one.value === b[i]?.value);

export interface SearchBoxProps {
  id: string | undefined;
  /** Whose field it is, where the form looks at the text as well, and what stood there at first. */
  name?: string;
  saved?: string;
  label: string;
  /** Its name for a screen reader, where no label stands beside it: above a list. */
  ariaLabel?: string;
  describedBy: string | undefined;
  isInvalid: boolean;
  isRequired: boolean;
  disabled: boolean;
  placeholder?: string;
  /** What was found for the text, or all there is. */
  shown: Choice[];
  chosen: Choice[];
  /** Any number of them: the list stays open. */
  isMany?: boolean;
  /** How many there are, whatever is looked for. */
  count?: number;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean, isByTyping: boolean) => void;
  /** What was typed since the last choice, and stands in the field; null for nothing. */
  find: string | null;
  onText: (text: string) => void;
  /** All that are chosen now. */
  onChoose: (choices: Choice[]) => void;
  /** Nothing is looked for any more; what is chosen stays. */
  onClearText: () => void;
  /** Takes away what is chosen. Without it there is no cross for that. */
  onClear?: () => void;
  /** Enter takes the first that is found, as in a <select>. Not where the text may mean something new. */
  marksFirst?: boolean;
  /** Instead of choices: searching, nothing found. */
  note?: string;
  /** `shown` still answers the text before this one: it is seen, and cannot be chosen. */
  isWaiting?: boolean;
  addLabel?: string;
  onAdd?: () => void;
  onBlur?: () => void;
  /** The control it takes the place of was in use. */
  hasFocus: boolean;
  ref: (el: HTMLInputElement) => void;
}

type RowNode = Kobalte.ComboboxRootItemComponentProps<Row>["item"];

/**
 * A list to look something up in: one choice, or several with a tick each.
 *
 * What stands in the field is decided here and nowhere else: `find`, or else the name
 * of the choice. Kobalte keeps that text too and writes it by itself, at Escape, at
 * Tab and with each new `value`; whatever it writes is put right at once.
 */
export function SearchBox(props: SearchBoxProps): JSX.Element {
  const inputs = useInputs();
  const own = createUniqueId();
  const hasFocus = untrack(() => props.hasFocus);
  let input: HTMLInputElement | undefined;
  let list: HTMLElement | undefined;
  let long: VirtualizerHandle | undefined;
  /** An arrow key, before there was a row to go to: then it is the first one, or the last. */
  let opened: "ArrowDown" | "ArrowUp" | undefined;
  /** The mouse is on the row already: scrolling to it would move it away. */
  let isByMouse = false;
  let isReset = false;
  /** Puts what should stand in the field there. */
  let agree: (() => void) | undefined;

  const rowId = (key: string): string => `${own}-${encodeURIComponent(key)}`;
  /** The one that stands in the field. */
  const single = (): Choice | undefined =>
    props.isMany || props.find !== null ? undefined : props.chosen[0];
  const text = (): string => props.find ?? single()?.label ?? "";
  /** Several cannot stand in one line. As a placeholder it makes room for what is typed. */
  const inShort = (): string | undefined => {
    if (!props.isMany || props.chosen.length === 0) return undefined;
    return props.chosen.length === 1
      ? props.chosen[0]?.label
      : inputs.text.selected(props.chosen.length);
  };

  /** When the list opened: these come first, or nobody finds them again among sixty. */
  const [first, setFirst] = createSignal<readonly string[]>([], { ownedWrite: true });
  const rows = createMemo((before: Row[] | undefined): Row[] => {
    // What is closing stays as it was, although nothing is looked for any more.
    if (!props.isOpen && before) return before;
    const isFirst = (choice: Choice): boolean => first().includes(choice.value);
    const sorted: Row[] =
      props.isMany && !props.find && first().length > 0
        ? [...props.shown.filter(isFirst), ...props.shown.filter((c) => !isFirst(c))]
        : props.shown;
    return props.addLabel ? [...sorted, { value: "", label: props.addLabel, isAdd: true }] : sorted;
  });
  /** With a new list Kobalte writes the text anew, so it is new only when a choice is. */
  const value = createMemo((): Row[] => props.chosen, { equals: isSame });

  /** Off by itself, or by a fieldset around it, which Kobalte does not see. */
  const isOff = (): boolean => props.disabled || input?.matches(":disabled") === true;
  const onOpenChange = (isOpen: boolean, by?: string): void => {
    if (isOpen && isOff()) return;
    if (isOpen) setFirst(untrack(() => props.chosen).map((c) => c.value));
    props.onOpenChange(isOpen, by === "input");
  };
  const choose = (picked: Row[]): void =>
    untrack(() => {
      if (isReset || props.isWaiting) return;
      if (props.isMany) {
        // Kobalte knows only those in the list, which may be a part of them.
        const others = props.chosen.filter((c) => !rows().some((row) => row.value === c.value));
        return props.onChoose([...others, ...picked]);
      }
      const [row] = picked;
      if (!row) return;
      props.onOpenChange(false, false);
      if (row.isAdd) props.onAdd?.();
      else props.onChoose([row]);
    });

  onSettled(() => {
    const el = input;
    if (!el) return;
    if (hasFocus) el.focus({ preventScroll: true });
    // An Enter that ends a word of an input method chooses nothing. Kobalte listens further out.
    // Safari has ended the word by then, and only the old key code still tells it.
    const hold = (e: KeyboardEvent): void => {
      // oxlint-disable-next-line typescript/no-deprecated
      if (e.isComposing || (e.key === "Enter" && e.keyCode === 229)) e.stopPropagation();
    };
    // Kobalte answers a reset by choosing nothing, and takes the focus for it.
    const reset = (): void => {
      isReset = true;
      setTimeout(() => (isReset = false));
    };
    const form = el.form;
    el.addEventListener("keydown", hold);
    form?.addEventListener("reset", reset, { capture: true });
    return () => {
      el.removeEventListener("keydown", hold);
      form?.removeEventListener("reset", reset, { capture: true });
    };
  });

  const Item = (item: { node: RowNode }): JSX.Element => {
    const row = (): Row => item.node.rawValue;
    return (
      <Kobalte.Item
        as="div"
        item={item.node}
        id={rowId(item.node.key)}
        class={[
          ROW,
          { "font-medium text-brand": row().isAdd, "data-selected:font-semibold": !props.isMany },
        ]}
        onPointerMove={() => (isByMouse = true)}
      >
        <Show when={row().isAdd}>
          <Plus class="size-4.5 shrink-0" />
        </Show>
        <Show when={props.isMany}>
          <span
            aria-hidden="true"
            class="flex size-5 shrink-0 items-center justify-center rounded-cell border border-edge bg-surface text-on-brand group-data-selected:border-brand group-data-selected:bg-brand"
          >
            <Check class="size-3.5 opacity-0 group-data-selected:opacity-100" />
          </span>
        </Show>
        <Kobalte.ItemLabel class="flex min-w-0 grow items-center gap-3">
          <RowText choice={row()} find={row().isAdd ? undefined : (props.find ?? undefined)} />
        </Kobalte.ItemLabel>
        <Show when={!props.isMany}>
          <Kobalte.ItemIndicator class="shrink-0 text-brand">
            <Check class="size-4.5" />
          </Kobalte.ItemIndicator>
        </Show>
      </Kobalte.Item>
    );
  };

  // Made inside of the root, which it asks.
  const Body = (): JSX.Element => {
    const box = Kobalte.useComboboxContext();
    const keys = () => box.listState().selectionManager();
    const nodes = createMemo((): RowNode[] => [...box.listState().collection()]);
    const isLong = createMemo(() => nodes().length > LONG);
    const at = (): number => nodes().findIndex((node) => node.key === keys().focusedKey());

    agree = () =>
      untrack(() => {
        const wanted = text();
        // Setting it comes back here, once the field has it.
        if (box.inputValue() !== wanted) return void box.setInputValue(wanted);
        // The browser puts this into the field at a reset, before anybody hears of it.
        if (input) input.defaultValue = wanted;
        // Chosen, or back after a search: the next letter takes its place, and is not added to it.
        if (single() && document.activeElement === input) input?.select();
      });
    createEffect(text, () => agree?.());
    createEffect(
      () => (props.isWaiting ? keys().focusedKey() : undefined),
      (key) => {
        if (key !== undefined) keys().setFocusedKey(undefined);
      },
    );
    createEffect(
      () => props.isOpen,
      (isOpen) => {
        // However it was opened, the next letter looks for another one.
        if (isOpen && untrack(single) && document.activeElement === input) input?.select();
        if (!isOpen) opened = undefined;
      },
    );
    createEffect(
      () => props.isOpen && !props.isWaiting,
      (isReady) => {
        if (!isReady || !opened || untrack(at) >= 0) return;
        const free = untrack(nodes).filter((node) => !node.disabled);
        const chosen = free.find((node) => keys().isSelected(node.key));
        keys().setFocusedKey((chosen ?? free.at(opened === "ArrowUp" ? -1 : 0))?.key);
      },
    );
    createEffect(
      () => ({
        find: props.marksFirst && props.isOpen ? props.find?.trim() : undefined,
        first: nodes().find((node) => !node.disabled)?.key,
      }),
      ({ find, first }) => {
        if (find && first && untrack(at) < 0) keys().setFocusedKey(first);
      },
    );

    const [said, setSaid] = createSignal("", { ownedWrite: true });
    createEffect(
      () => {
        if (!props.isOpen) return "";
        if (props.isWaiting) return inputs.text.searching;
        return props.note ?? inputs.text.matches(props.shown.length);
      },
      (now) => {
        if (!now) return void setSaid("");
        const timer = setTimeout(() => setSaid(now), SAY_AFTER);
        return () => clearTimeout(timer);
      },
    );

    const enter = (): void => {
      input?.focus({ preventScroll: true });
      if (untrack(single)) input?.select();
      if (!untrack(() => props.isOpen)) onOpenChange(true);
    };
    /** The picture and the second line belong to the field, and a press on them as well. */
    const isBeside = (e: MouseEvent): boolean =>
      !isOff() && e.target !== input && !(e.target as Element).closest("button");
    const scrollTo = (key: string): void => {
      if (isByMouse || !list) return;
      if (untrack(isLong)) return long?.scrollToIndex(untrack(at), { align: "nearest" });
      const row = document.getElementById(rowId(key))?.getBoundingClientRect();
      const { top, bottom } = list.getBoundingClientRect();
      if (!row) return;
      if (row.top < top) list.scrollTop -= top - row.top + 4;
      else if (row.bottom > bottom) list.scrollTop += row.bottom - bottom + 4;
    };

    return (
      <>
        <Kobalte.Control<Row>
          class={[BOX, { "cursor-text": !props.disabled }]}
          onMouseDown={(e: MouseEvent) => {
            // The focus stays in the field: without it the list closes, and the arrow opens it again.
            if (e.target !== input) e.preventDefault();
          }}
          onClick={(e: MouseEvent) => {
            if (isBeside(e)) enter();
          }}
        >
          {/*
            What comes and goes has a place of its own, before the input and after it. Beside
            it, the input itself is taken out and put back, and loses the focus.
          */}
          <span class="contents">
            <Show when={single()?.isPerson}>
              <span class="flex items-center ps-3">
                <Avatar name={single()?.label ?? ""} size="small" />
              </span>
            </Show>
          </span>
          <Kobalte.Input
            id={props.id}
            ref={(el: HTMLInputElement) => {
              input = el;
              props.ref(el);
            }}
            data-name={props.name}
            data-saved={props.saved}
            aria-label={props.ariaLabel}
            aria-required={props.isRequired ? "true" : undefined}
            aria-invalid={props.isInvalid ? "true" : undefined}
            aria-describedby={
              [props.describedBy, (single()?.detail || inShort()) && `${own}-more`]
                .filter(Boolean)
                .join(" ") || undefined
            }
            aria-activedescendant={
              !props.isOpen || at() < 0 ? undefined : rowId(nodes()[at()]!.key)
            }
            autocapitalize="none"
            dir="auto"
            placeholder={inShort() ?? (props.chosen.length === 0 ? props.placeholder : undefined)}
            class={[
              BARE,
              "from-page-edge text-ellipsis",
              { "placeholder:text-ink!": inShort() !== undefined },
            ]}
            onInput={(e: InputEvent & { currentTarget: HTMLInputElement }) => {
              isByMouse = false;
              opened = undefined;
              // What is looked for in a list is no answer, and no business of the form.
              if (!props.name) e.stopPropagation();
              props.onText(e.currentTarget.value);
            }}
            // The browser's own word that the text is another one, on leaving the field.
            onChange={(e: Event) => {
              if (!props.name) e.stopPropagation();
            }}
            onKeyDown={(e: KeyboardEvent) => {
              isByMouse = false;
              const isArrow = e.key === "ArrowDown" || e.key === "ArrowUp";
              // The browser would move the caret, and what is selected is no more.
              if (isArrow) e.preventDefault();
              if (isArrow && (!props.isOpen || props.isWaiting)) opened = e.key as typeof opened;
              else opened = undefined;
              if (e.key === "Enter" && props.isOpen && at() < 0 && !props.isWaiting)
                onOpenChange(false);
            }}
            onFocus={() => {
              if (untrack(single)) input?.select();
            }}
            onMouseDown={(e: MouseEvent) => {
              // The browser puts the caret into the name, on the phone after the click.
              if (single()) e.preventDefault();
            }}
            onClick={enter}
            onBlur={() => {
              // Another window is no other field.
              if (document.activeElement !== input) props.onBlur?.();
            }}
          />
          <span class="contents">
            {/* Two people can have one name, also once one of them is chosen. */}
            <Show when={single()?.detail}>
              <span
                id={`${own}-more`}
                title={single()?.detail}
                class="figures flex max-w-1/2 shrink-0 items-center text-small text-ink-2"
              >
                <span class="truncate">{single()?.detail}</span>
              </span>
            </Show>
            <Show when={inShort()}>
              <span id={`${own}-more`} class="sr-only">
                {props.chosen.map((c) => c.label).join(", ")}
              </span>
            </Show>
            {/* One cross: for what was typed, and without that for what is chosen. */}
            <Show
              when={!props.disabled && (props.find || (props.chosen.length > 0 && props.onClear))}
            >
              <button
                type="button"
                tabindex={-1}
                aria-label={
                  props.find ? inputs.text.clearSearch : `${inputs.text.clear}: ${props.label}`
                }
                class="flex w-9 shrink-0 cursor-pointer items-center justify-center text-ink-2 hover:text-ink"
                onClick={() => {
                  if (isOff()) return;
                  if (props.find) props.onClearText();
                  else props.onClear?.();
                  input?.focus({ preventScroll: true });
                }}
              >
                <X class="size-4" />
              </button>
            </Show>
          </span>
          {/* For the mouse alone: the field opens the list itself. */}
          <Kobalte.Trigger
            aria-hidden="true"
            class="flex shrink-0 cursor-pointer items-center pe-3 ps-1 text-ink-2"
          >
            <ChevronDown class="size-4.5" />
          </Kobalte.Trigger>
        </Kobalte.Control>
        <span role="status" class="sr-only">
          {said()}
        </span>
        <Kobalte.Portal>
          {/* A press on the scroll bar or the foot must not take the focus out of the field. */}
          <Kobalte.Content
            class={POPUP}
            onMouseDown={(e: MouseEvent) => e.preventDefault()}
            onInteractOutside={(e: Event) => {
              // It is closed, and only fades out. Kobalte would close it again a moment later, and
              // that hits the list of whoever types again by then.
              if (!untrack(() => props.isOpen)) e.preventDefault();
            }}
          >
            <Show when={props.note}>
              <p class="px-4 py-3 text-ink-2">{props.note}</p>
            </Show>
            <Kobalte.Listbox<Row, never, "div">
              as="div"
              ref={(el: HTMLElement) => {
                list = el;
                // Safari makes a click of a tap only where something listens; Solid listens on the document.
                el.addEventListener("click", () => undefined);
              }}
              aria-busy={props.isWaiting ? "true" : undefined}
              scrollToItem={scrollTo}
              class={[
                LIST,
                "transition-opacity empty:hidden",
                // Most answers are there before that is seen.
                { "pointer-events-none opacity-50 delay-200": props.isWaiting },
              ]}
            >
              {() => (
                <Show
                  when={isLong()}
                  fallback={
                    <For each={nodes()} keyed={(node) => node.key}>
                      {(node) => <Item node={node()} />}
                    </For>
                  }
                >
                  <Virtualizer
                    ref={long}
                    data={nodes()}
                    scrollRef={list}
                    // The space over the first row.
                    startMargin={4}
                    keepMounted={at() < 0 ? undefined : [at()]}
                  >
                    {(node) => <Item node={node} />}
                  </Virtualizer>
                </Show>
              )}
            </Kobalte.Listbox>
            <Show when={props.isMany && props.chosen.length > 0}>
              <div class="flex items-center justify-between gap-4 border-t border-line py-1 pe-1 ps-4">
                <span class="text-small text-ink-2">
                  {inputs.text.selectedOf(props.chosen.length, props.count ?? props.shown.length)}
                </span>
                <Button variant="quiet" size="small" onClick={() => props.onChoose([])}>
                  {inputs.text.clearAll}
                </Button>
              </div>
            </Show>
          </Kobalte.Content>
        </Kobalte.Portal>
      </>
    );
  };

  const shared = {
    get options() {
      return rows();
    },
    optionValue: keyOf,
    optionTextValue: "label" as const,
    optionLabel: "label" as const,
    optionDisabled: (row: Row) => row.disabled ?? false,
    // What is found is for the page to say.
    defaultFilter: () => true,
    // Rows of our own: Kobalte draws all of them anew with each letter.
    virtualized: true,
    get open() {
      return props.isOpen;
    },
    onOpenChange,
    // The one that is chosen, once more, closes the list; a reset is no choice.
    get allowDuplicateSelectionEvents() {
      return !isReset;
    },
    closeOnSelection: false,
    // After what was typed has reached us: until then the two differ by right.
    onInputChange: () => queueMicrotask(() => agree?.()),
    allowsEmptyCollection: true,
    shouldFocusWrap: true,
    removeOnBackspace: false,
    noResetInputOnBlur: true,
    get disabled() {
      return props.disabled;
    },
    get validationState() {
      return props.isInvalid ? ("invalid" as const) : undefined;
    },
    translations: {
      focusAnnouncement: (text: string) => text,
      // Said by the field itself, with what is wrong if there is nothing.
      countAnnouncement: () => "",
      selectedAnnouncement: (text: string) => text,
      // Out of the reading order, see above.
      triggerLabel: "",
      get listboxLabel() {
        return props.label;
      },
    },
    placement: "bottom-start" as const,
    gutter: 4,
    sameWidth: true,
    role: "presentation" as const,
  };

  return (
    <>
      {props.isMany ? (
        <Kobalte.Root<Row>
          {...shared}
          multiple
          value={value()}
          defaultValue={value()}
          onChange={choose}
        >
          <Body />
        </Kobalte.Root>
      ) : (
        <Kobalte.Root<Row>
          {...shared}
          disallowEmptySelection
          value={value()[0] ?? null}
          defaultValue={value()[0]}
          onChange={(row) => choose(row ? [row] : [])}
        >
          <Body />
        </Kobalte.Root>
      )}
    </>
  );
}
