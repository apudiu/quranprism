import type { JSX } from "@solidjs/web";
import {
  Show,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  omit,
  untrack,
  type Accessor,
} from "solid-js";

import { ChevronDown } from "../../icons";
import { onDemand } from "../../overlay/on-demand";
import { tellNow } from "../base/context";
import { BARE, BOX } from "../base/parts";
import { useInputs } from "./settings";
import type { ControlProps } from "./TypedInput";
import type { Choice } from "../pick/choice";
import { plain, tidy } from "../pick/matching";

export type { Choice };

/** Choices that are all there, or that are asked for with each text. */
type Search =
  | { onSearch?: undefined; choicesFor?: undefined; hasFailed?: undefined }
  | {
      /**
       * Called with each text that is typed, and with what stands there when the
       * list opens ("" if nothing was typed); all `choices` that come are then
       * shown as they are. Wait a moment before asking the API: this does not.
       */
      onSearch: (text: string) => void;
      /**
       * The text that `choices` are the answer to. Keep it together with them, in
       * one answer, and not with what is asked now. Until it is the text that
       * stands in the field, there is nothing to choose: the list for "Rina" must
       * not be chosen from by somebody who typed "Karim".
       */
      choicesFor: string | undefined;
      hasFailed?: boolean;
    };

/**
 * An answer that is read again is put into the object of the one before: the same
 * object is then another person. So it is read field by field, and kept as a copy.
 */
const copied = (choice: Choice | null | undefined): Choice | null =>
  choice ? { ...choice } : null;

export type ComboboxProps = Omit<ControlProps, "defaultValue" | "onRead"> &
  Search & {
    /** The name of the field, for the list. */
    label: string;
    choices: Choice[];
    /** What the record holds. It need not be among the choices. */
    defaultChoice?: Choice | null;
    onPick?: (choice: Choice | null) => void;
    /** Instead of "Nothing matches.", where the page knows better why. */
    noMatches?: string;
    /** Makes a new one of the typed text, and answers with it; null when it did not work. */
    onAdd?: (text: string) => Promise<Choice | null>;
    /** "Add 'Machine operator'" */
    addLabel?: (text: string) => string;
  };

/** What the field knows by itself, before the list is there and after. */
export interface Picking {
  chosen: Accessor<Choice | null>;
  /** What is looked for; null until something was typed since the last choice. */
  query: Accessor<string | null>;
  wanted: Accessor<string>;
  isOpen: Accessor<boolean>;
  input: () => HTMLInputElement | undefined;
  bind: (el: HTMLInputElement) => void;
  openAll: () => void;
  close: () => void;
  typed: (text: string) => void;
  /** The text goes, and what is chosen stays. */
  forget: () => void;
  take: (choice: Choice) => void;
  takeAway: () => void;
  left: () => void;
}

/**
 * A choice from a list too long for a Select, inside a Field. Typing looks for
 * it: among `choices`, or, with `onSearch`, wherever the page asks for them.
 * The form gets the value of what was chosen, under the name of the Field.
 *
 * Text that was typed and not chosen stays, and is no answer: the form says so.
 * As soon as the text of a choice is changed, the choice is gone, so an old id
 * is never sent under a new name.
 *
 * The list and its keys are Kobalte's and come on demand; until then it is a field
 * to type in. Kobalte is told to leave alone what was typed: by itself it empties
 * the field, or puts the old choice back.
 *
 * What only an open list needs is in FoundBox: pages with a picker are the heaviest.
 */
export function Combobox(props: ComboboxProps): JSX.Element {
  const inputs = useInputs();
  const detailId = createUniqueId();
  const rest = omit(
    props,
    "class",
    "name",
    "label",
    "choices",
    "defaultChoice",
    "onSearch",
    "choicesFor",
    "hasFailed",
    "onPick",
    "noMatches",
    "onAdd",
    "addLabel",
    "ref",
    "required",
  );
  const [chosen, setChosen] = createSignal<Choice | null>(
    untrack(() => copied(props.defaultChoice)),
  );
  /** What is looked for; null until something was typed since the last choice. */
  const [query, setQuery] = createSignal<string | null>(null);
  const [isOpen, setOpen] = createSignal(false);
  const [live, getLive] = onDemand(() => import("../pick/live/FoundBox"));
  /** What was chosen here or stood in the record, by its value: a reset goes back to one of them. */
  const seen = new Map<string, Choice>();
  let input: HTMLInputElement | undefined;
  let hidden: HTMLInputElement | undefined;

  const wanted = createMemo(() => tidy(query() ?? ""));
  /** Puts a value where the form finds it, and tells the form. */
  const setValue = (picked: Choice | null): void => {
    const choice = copied(picked);
    if (choice) seen.set(choice.value, choice);
    setChosen(choice);
    const value = choice?.value ?? "";
    if (!hidden || hidden.value === value) return;
    hidden.value = value;
    hidden.dispatchEvent(new InputEvent("input", { bubbles: true }));
  };
  /**
   * Only for who is in the field. What was typed or pressed before the page was
   * live comes again, and a list would open over what the person does by now.
   */
  const open = (): boolean => {
    if (props.disabled || untrack(isOpen)) return false;
    if (!untrack(live) && document.activeElement !== input) return false;
    setOpen(true);
    void getLive().then((part) => {
      if (!part) setOpen(false);
    });
    return true;
  };
  /** Opened without typing: all there is to choose from, or what was found for the text. */
  const openAll = (): void => {
    if (open()) props.onSearch?.(untrack(wanted));
  };
  const close = (): void => {
    setOpen(false);
  };
  const take = (choice: Choice): void => {
    if (input) input.value = choice.label;
    setQuery(null);
    setValue(choice);
    close();
    props.onPick?.(choice);
  };
  const typed = (text: string): void => {
    const hadChoice = untrack(chosen) !== null;
    setQuery(text);
    setValue(null);
    if (hadChoice) props.onPick?.(null);
    open();
    props.onSearch?.(tidy(text));
  };
  tellNow(props, {
    words: () =>
      [props.defaultChoice?.label, props.defaultChoice?.detail].filter(Boolean).join(", "),
    use() {
      const choice = props.defaultChoice ?? null;
      if (choice) return take(choice);
      if (input) input.value = "";
      setQuery(null);
      setValue(null);
      close();
      props.onPick?.(null);
    },
  });
  const problem = (): string => (wanted() && !chosen() ? inputs.text.chooseFromList : "");
  createEffect(problem, (message) => input?.setCustomValidity(message));

  // The record was loaded, or loaded again: it shows where nobody chose or typed.
  createEffect(
    () => copied(props.defaultChoice),
    (choice) => {
      if (!hidden || !input) return;
      // Typed before the page was live: that is no longer the choice of the record.
      const isTypedEarly = hidden.dataset.saved === undefined && input.value !== input.defaultValue;
      if (isTypedEarly) {
        setQuery(input.value);
        setChosen(null);
      }
      if (choice) seen.set(choice.value, choice);
      const isUntouched =
        !isTypedEarly && !untrack(query)?.trim() && hidden.value === (hidden.dataset.saved ?? "");
      hidden.dataset.saved = choice?.value ?? "";
      if (isUntouched) {
        // Emptied and saved like that is as good as untouched, too.
        setQuery(null);
        setValue(choice);
      }
    },
  );
  createEffect(
    () => undefined,
    () => {
      const owner = hidden?.form;
      if (!owner) return;
      const reset = (): void => {
        setQuery(null);
        close();
        setValue(seen.get(hidden?.dataset.saved ?? "") ?? null);
        if (input) input.value = untrack(chosen)?.label ?? "";
      };
      owner.addEventListener("reset", reset);
      return () => owner.removeEventListener("reset", reset);
    },
  );

  const left = (): void => {
    close();
    // Typed in full, letter for letter: that is a choice too, unless two have the name.
    // What was found by a search may not be all that have it.
    const text = plain(untrack(query) ?? "");
    if (props.onSearch || !text) return;
    const same = props.choices.filter((c) => plain(c.label) === text);
    if (same.length === 1 && same[0]) take(same[0]);
  };
  const pick: Picking = {
    chosen,
    query,
    wanted,
    isOpen,
    input: () => input,
    bind(el) {
      input = el;
      el.setCustomValidity(untrack(problem));
      if (typeof props.ref === "function") props.ref(el);
    },
    openAll,
    close,
    typed,
    forget() {
      setQuery(null);
      if (untrack(isOpen)) props.onSearch?.("");
    },
    take,
    takeAway() {
      setQuery(null);
      setValue(null);
      close();
      props.onPick?.(null);
    },
    left,
  };
  const label = (): string => props.defaultChoice?.label ?? "";
  const detail = (): string | undefined => (query() === null ? chosen()?.detail : undefined);

  return (
    <>
      {/* Disabled with the other: a form does not ask for what cannot be filled in. */}
      <input
        type="hidden"
        autocomplete="off"
        ref={hidden}
        name={props.name}
        disabled={props.disabled}
      />
      <Show
        when={live()}
        keyed
        fallback={
          <div class={BOX}>
            <input
              {...rest}
              ref={[(el) => (input = el), props.ref]}
              type="text"
              role="combobox"
              data-name={props.name}
              aria-required={props.required ? "true" : undefined}
              aria-autocomplete="list"
              aria-expanded="false"
              autocapitalize="none"
              spellcheck="false"
              dir="auto"
              defaultValue={label()}
              class={[BARE, "from-page-edge"]}
              onInput={(e) => typed(e.currentTarget.value)}
              onClick={openAll}
              // Also when the full field takes the place of this one, while somebody types in
              // it. They have not left it then: the list stays open, and nothing is wrong yet.
              onBlur={() => {
                if (!untrack(live)) left();
              }}
              onFocusOut={(e) => {
                if (untrack(live)) e.stopPropagation();
              }}
              aria-describedby={
                [props["aria-describedby"], detail() && detailId].filter(Boolean).join(" ") ||
                undefined
              }
              onKeyDown={(e) => {
                if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                e.preventDefault();
                openAll();
              }}
            />
            <Show when={detail()}>
              <span
                id={detailId}
                class="figures flex max-w-1/2 shrink-0 items-center pe-2 text-small text-ink-2"
              >
                <span class="truncate">{detail()}</span>
              </span>
            </Show>
            <span
              aria-hidden="true"
              class="pointer-events-none flex shrink-0 items-center pe-3 text-ink-2"
            >
              <ChevronDown class="size-4.5" />
            </span>
          </div>
        }
      >
        {({ FoundBox }) => <FoundBox box={props} pick={pick} />}
      </Show>
    </>
  );
}
