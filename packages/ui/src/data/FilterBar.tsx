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

import { NativePick } from "../form/pick/NativePick";
import { withValue } from "../form/base/offered";
import { BARE, BARE_BOX, BARE_CONTROL } from "../form/base/parts";
import type { Option } from "../form/base/Select";
import { Button } from "../foundation/Button";
import { Search, X } from "../icons";
import { Sheet } from "../overlay/Dialog";
import { useText } from "../provider";
import { useDataText } from "./settings";

export interface Filter {
  id: string;
  /** "Department" */
  label: string;
  /** What it is set to; undefined when it lets everything through. */
  value: string | undefined;
  /**
   * What can be chosen. Without it, or a control, the filter can only be taken
   * away: one that a link from another page has set.
   */
  options?: Option[];
  /** The option that lets everything through: "All departments". */
  any?: string;
  /** What the value is called, while or where the options do not say it. */
  valueLabel?: string;
  /** Instead of a list of options, such as a MonthInput. It calls onFilter itself. */
  control?: () => JSX.Element;
}

export interface FilterBarProps {
  /** "Find employees" */
  label: string;
  search?: {
    /** What is searched: "Name or code". */
    label: string;
    /**
     * The text the list was asked with. Keep it with the list and out of the
     * address: names would stay in the history of a shared browser.
     */
    value: string;
    /** After a short pause in the typing, or at once with Enter. */
    onSearch: (text: string) => void;
  };
  /** At most four; more is a page of its own. */
  filters?: Filter[];
  /** undefined takes the filter away. */
  onFilter?: (id: string, value: string | undefined) => void;
  /** Takes away all filters and the text. */
  onClear: () => void;
}

/** A pause in the typing: long enough not to ask for every letter. */
const PAUSE = 300;

/**
 * What a list is searched and filtered by. On the phone the filters are behind a
 * button. Whatever is set stands under it and can be taken away there, also a
 * filter that this person is not offered.
 *
 * It holds nothing but the text being typed. What applies comes from the page.
 */
export function FilterBar(props: FilterBarProps): JSX.Element {
  const words = useDataText();
  const [isOpen, setOpen] = createSignal(false);
  let bar: HTMLDivElement | undefined;
  let chips: HTMLUListElement | undefined;
  let emptySearch: (() => void) | undefined;

  const filters = (): Filter[] => props.filters ?? [];
  const offered = (): Filter[] => filters().filter((f) => f.options || f.control);
  const active = createMemo(() => filters().filter((f) => f.value !== undefined));
  const valueName = (filter: Filter): string | undefined =>
    filter.options?.find((o) => o.value === filter.value)?.label ?? filter.valueLabel;
  const name = (filter: Filter): string => {
    const value = valueName(filter);
    return value ? words.filterValue(filter.label, value) : filter.label;
  };

  /** The place of the chip that was pressed, which is gone after that. */
  let removed: number | undefined;
  createEffect(active, (now) => {
    if (removed === undefined) return;
    const left = chips?.querySelectorAll<HTMLElement>("button[data-chip]");
    const next = now.length > 0 ? left?.[Math.min(removed, left.length - 1)] : undefined;
    removed = undefined;
    const first = [...(bar?.querySelectorAll<HTMLElement>("input, select, button") ?? [])].find(
      (el) => el.checkVisibility?.() ?? true,
    );
    (next ?? first)?.focus({ preventScroll: true });
  });

  return (
    <div role="search" aria-label={props.label} class="mb-4">
      <div ref={bar} class="flex flex-wrap items-center gap-2 print:hidden">
        <Show when={props.search !== undefined}>
          <SearchBox
            label={props.search?.label ?? ""}
            value={props.search?.value ?? ""}
            onSearch={(text) => props.search?.onSearch(text)}
            empty={(fn) => (emptySearch = fn)}
          />
        </Show>
        <Show when={offered().length > 0}>
          <div class="hidden flex-wrap items-center gap-2 md:flex">
            <For each={offered()} keyed={(filter) => filter.id}>
              {(filter) => (
                <div class="w-44">
                  <FilterControl
                    filter={filter()}
                    onFilter={(value) => props.onFilter?.(filter().id, value)}
                  />
                </div>
              )}
            </For>
          </div>
          <Button
            class="shrink-0 md:hidden"
            aria-haspopup="dialog"
            aria-expanded={isOpen() ? "true" : "false"}
            onClick={() => setOpen(true)}
          >
            {words.filters(active().length)}
          </Button>
          <Sheet
            open={isOpen()}
            onOpenChange={setOpen}
            title={words.filters(0)}
            footer={
              <Button variant="primary" class="w-full" onClick={() => setOpen(false)}>
                {words.showList}
              </Button>
            }
          >
            <div class="grid gap-4">
              <For each={offered()} keyed={(filter) => filter.id}>
                {(filter) => (
                  <FilterControl
                    filter={filter()}
                    hasLabel
                    onFilter={(value) => props.onFilter?.(filter().id, value)}
                  />
                )}
              </For>
            </div>
          </Sheet>
        </Show>
      </div>
      <Show when={active().length > 0}>
        <ul ref={chips} class="mt-2 flex flex-wrap items-center gap-2">
          <For each={active()} keyed={(filter) => filter.id}>
            {(filter, index) => (
              <li class="max-w-full min-w-0">
                <button
                  type="button"
                  data-chip=""
                  aria-label={words.removeFilter(name(filter()))}
                  class="flex min-h-11 max-w-full items-center gap-1.5 rounded-control border border-line bg-surface pr-2 pl-3 text-small hover:border-edge md:min-h-8"
                  onClick={() => {
                    removed = index();
                    props.onFilter?.(filter().id, undefined);
                  }}
                >
                  <span class="truncate leading-normal">{name(filter())}</span>
                  <X class="size-4 text-ink-2" />
                </button>
              </li>
            )}
          </For>
          <li>
            <Button
              variant="quiet"
              size="small"
              class="print:hidden"
              onClick={() => {
                removed = 0;
                emptySearch?.();
                props.onClear();
              }}
            >
              {words.clearFilters}
            </Button>
          </li>
        </ul>
      </Show>
    </div>
  );
}

function SearchBox(props: {
  label: string;
  value: string;
  onSearch: (text: string) => void;
  /** Hands out what takes away the text, also one that was not searched yet. */
  empty: (fn: () => void) => void;
}): JSX.Element {
  const words = useDataText();
  let input: HTMLInputElement | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** What the page was told last, or told us. */
  let known = untrack(() => props.value);
  const [hasText, setHasText] = createSignal(known !== "");

  // One Bangla letter can be typed in two ways, and the API compares one of them.
  const asSent = (): string => input?.value.trim().normalize("NFC") ?? "";
  // oxlint-disable-next-line solid/reactivity -- handed out once, for as long as the box is there
  props.empty(() => {
    clearTimeout(timer);
    known = "";
    setHasText(false);
    if (input) input.value = "";
  });
  const send = (): void => {
    clearTimeout(timer);
    const text = asSent();
    if (text === known) return;
    known = text;
    props.onSearch(text);
  };
  createEffect(
    () => props.value,
    (value) => {
      // Our own text comes back while the person types on; only another one counts.
      if (value === known || !input) return;
      clearTimeout(timer);
      known = value;
      input.value = value;
      setHasText(value !== "");
    },
  );
  onSettled(() => {
    // Typed before the page was live.
    if (input && asSent() !== known) {
      setHasText(input.value !== "");
      send();
    }
    return () => clearTimeout(timer);
  });

  return (
    <div class={[BARE_BOX, "min-w-0 grow max-md:basis-40 md:max-w-80 md:basis-64"]}>
      <span class="pointer-events-none flex items-center pl-3 text-ink-3">
        <Search />
      </span>
      <input
        ref={input}
        type="search"
        autocomplete="off"
        spellcheck="false"
        enterkeyhint="search"
        aria-label={props.label}
        placeholder={props.label}
        defaultValue={known}
        class={[BARE, "[&::-webkit-search-cancel-button]:hidden"]}
        onInput={(e) => {
          setHasText(e.currentTarget.value !== "");
          clearTimeout(timer);
          timer = setTimeout(send, PAUSE);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") send();
        }}
      />
      <button
        type="button"
        title={words.clearSearch}
        aria-label={words.clearSearch}
        class={[
          "flex w-11 shrink-0 items-center justify-center rounded-control text-ink-2 hover:text-ink focus-visible:outline-offset-[-4px]",
          { invisible: !hasText() },
        ]}
        onClick={() => {
          if (!input) return;
          input.value = "";
          setHasText(false);
          input.focus();
          send();
        }}
      >
        <X class="size-4.5" />
      </button>
    </div>
  );
}

/** Not the Select of a form: what it shows is always what the page says. */
function FilterControl(props: {
  filter: Filter;
  hasLabel?: boolean;
  onFilter: (value: string | undefined) => void;
}): JSX.Element {
  const text = useText();
  const id = createUniqueId();
  let select: HTMLSelectElement | undefined;
  const value = (): string => props.filter.value ?? "";
  const options = createMemo(() => {
    const list = props.filter.options ?? [];
    return withValue(
      [{ value: "", label: props.filter.any ?? props.filter.label }, ...list],
      [
        value()
          ? {
              value: value(),
              label: props.filter.valueLabel ?? (list.length > 0 ? text.noLongerOffered : ""),
            }
          : undefined,
      ],
    );
  });
  createEffect(
    () => ({ value: value(), options: options() }),
    (now, before) => {
      if (!select) return;
      // Chosen before the page was live.
      if (!before && select.value !== now.value) props.onFilter(select.value || undefined);
      else select.value = now.value;
    },
  );
  return (
    <Show
      when={props.filter.control}
      fallback={
        <>
          <Show when={props.hasLabel}>
            <label for={id} class="mb-1 block text-small font-medium text-ink-2">
              {props.filter.label}
            </label>
          </Show>
          <NativePick
            ref={(el) => (select = el)}
            id={id}
            autocomplete="off"
            aria-label={props.hasLabel ? undefined : props.filter.label}
            class={BARE_CONTROL}
            options={options()}
            start={value()}
            now={value()}
            onChange={(e) => props.onFilter(e.currentTarget.value || undefined)}
          />
        </>
      }
    >
      {(control) => control()()}
    </Show>
  );
}
