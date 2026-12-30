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

import { Button, IconButton } from "../foundation/Button";
import { CircleAlert, X } from "../icons";
import { currentOpener, giveBack, takeFocus } from "../overlay/opener";
import { showToast } from "../overlay/Toaster";
import { useText } from "../provider";
import { useDataText, type BulkCounts } from "./settings";

export interface BulkItem {
  /** The key of its row. */
  id: string;
  /**
   * Who or what it was about. Two people can have one name, so with the code where
   * the reader may see it: "Rina Akter, E-0042".
   */
  label: string;
  /**
   * "unknown" when no clear answer came: it may have been done. When the whole call
   * got none, that is every one of them.
   */
  status: "done" | "unchanged" | "refused" | "unknown";
  /** Why it was refused, or what came of it. */
  text?: string;
}

const isOpen = (item: BulkItem): boolean => item.status === "refused" || item.status === "unknown";

/**
 * What is ticked after an answer: `setPicked(tickedAfter(items))`. What was done is not
 * any more, what can be tried again is, and what was not in it stays as it is: somebody
 * may have ticked others meanwhile, or decided about one row by its menu.
 */
export const tickedAfter =
  (items: readonly BulkItem[]) =>
  (now: ReadonlySet<string>): ReadonlySet<string> => {
    const ticked = new Set(now);
    for (const item of items) {
      if (isOpen(item)) ticked.add(item.id);
      else ticked.delete(item.id);
    }
    return ticked;
  };

/**
 * What a call for many did, above the list it was about. Those that were refused
 * or got no answer come first, with the reason, and can be tried again alone. When
 * there are none, a short message says so instead, and it closes itself.
 *
 * What comes back from trying again is put into the whole: "40 done", not "2 done".
 */
export function BulkResult(props: {
  /** undefined while there is no answer to show. */
  items: readonly BulkItem[] | undefined;
  onClose: () => void;
  /** Left out where trying again cannot help. */
  onRetry?: (ids: string[]) => void;
  isRetrying?: boolean;
  /**
   * The keys of the table, where the list has tick boxes. Only what is still
   * ticked is tried again.
   */
  picked?: ReadonlySet<string>;
}): JSX.Element {
  const words = useDataText();
  const [shown, setShown] = createSignal<readonly BulkItem[]>();
  /** What was shown when somebody tried again, and what for. */
  let retried: { all: readonly BulkItem[]; ids: ReadonlySet<string> } | undefined;
  let opener: HTMLElement | null = null;
  createEffect(
    () => props.items,
    (items) => {
      if (!items) {
        setShown(undefined);
        return;
      }
      const before = retried;
      retried = undefined;
      const again = new Map(items.map((item) => [item.id, item]));
      const all =
        before && items.every((item) => before.ids.has(item.id))
          ? before.all.map((item) => again.get(item.id) ?? item)
          : items;
      if (all.some(isOpen)) {
        opener ??= currentOpener();
        setShown(all);
        return;
      }
      setShown(undefined);
      showToast(words.bulk(countsOf(all)));
      props.onClose();
    },
  );
  createEffect(shown, (now, before) => {
    if (now || !before) return;
    // The focus was on a button in it, which is gone.
    const at = document.activeElement;
    if (!at || at === document.body) giveBack(opener);
    opener = null;
  });
  return (
    <Show when={shown()}>
      {(items) => (
        <Result
          items={items()}
          counts={countsOf(items())}
          picked={props.picked}
          onClose={() => {
            retried = undefined;
            props.onClose();
          }}
          onRetry={
            props.onRetry &&
            ((ids) => {
              retried = { all: untrack(items), ids: new Set(ids) };
              props.onRetry?.(ids);
            })
          }
          isRetrying={props.isRetrying}
        />
      )}
    </Show>
  );
}

function countsOf(items: readonly BulkItem[]): BulkCounts {
  const all = { done: 0, unchanged: 0, refused: 0, unknown: 0 };
  for (const item of items) all[item.status]++;
  return all;
}

function Result(props: {
  items: readonly BulkItem[];
  counts: BulkCounts;
  picked?: ReadonlySet<string>;
  onClose: () => void;
  onRetry?: (ids: string[]) => void;
  isRetrying?: boolean;
}): JSX.Element {
  const text = useText();
  const words = useDataText();
  const heading = createUniqueId();
  let title: HTMLHeadingElement | undefined;
  const open = createMemo(() => [
    ...props.items.filter((item) => item.status === "refused"),
    ...props.items
      .filter((item) => item.status === "unknown")
      .map((item) => ({ ...item, text: item.text ?? words.noAnswer })),
  ]);
  // What was done is counted above, and that is all there is to say about it.
  const rest = createMemo(() => props.items.filter((item) => item.status === "unchanged"));
  const again = createMemo(() =>
    open()
      .map((item) => item.id)
      .filter((id) => props.picked?.has(id) ?? true),
  );
  const canRetry = createMemo(() => props.onRetry !== undefined && again().length > 0);
  // Whoever ticked rows far down the list would not see that some were refused.
  onSettled(() => {
    takeFocus(() => title);
  });
  createEffect(canRetry, (can, could) => {
    // The focus was on the button, which is gone.
    const at = document.activeElement;
    if (could && !can && (!at || at === document.body)) title?.focus({ preventScroll: true });
  });
  return (
    <section aria-labelledby={heading} class="mb-4 border-y border-line py-3">
      <div class="flex items-start gap-3">
        <CircleAlert class="mt-0.5 text-attn" />
        <h2
          ref={title}
          id={heading}
          role="alert"
          tabindex="-1"
          class="figures min-w-0 grow scroll-mt-24 font-semibold"
        >
          {words.bulk(props.counts)}
        </h2>
        <IconButton
          icon={X}
          label={text.close}
          class="-my-2.5 md:-my-1.5 print:hidden"
          onClick={() => props.onClose()}
        />
      </div>
      <div class="md:ps-8">
        <List items={open()} label={words.bulk(props.counts)} />
        <Show when={canRetry()}>
          <Button
            size="small"
            class="mt-3 print:hidden"
            busy={props.isRetrying}
            onClick={() => props.onRetry?.(again())}
          >
            {words.retry(again().length)}
          </Button>
        </Show>
        <Show when={rest().length > 0}>
          <details class="mt-2">
            <summary class="text-small">{words.bulkRest(props.counts)}</summary>
            <List items={rest()} label={words.bulkRest(props.counts)} />
          </details>
        </Show>
      </div>
    </section>
  );
}

/** Up to 500 of them, so it scrolls by itself and does not push the page away. */
function List(props: { items: BulkItem[]; label: string }): JSX.Element {
  return (
    <div role="region" aria-label={props.label} tabindex="0" class="mt-2 max-h-80 overflow-y-auto">
      <ul class="text-table">
        <For each={props.items} keyed={(item) => item.id}>
          {(item) => (
            <li class="border-t border-line py-2 [overflow-wrap:anywhere] md:grid md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-4">
              <span class="block font-semibold">
                <bdi>{item().label}</bdi>
              </span>
              <span class="block text-ink-2">{item().text}</span>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
