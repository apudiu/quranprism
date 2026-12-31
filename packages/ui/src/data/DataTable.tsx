import type { JSX } from "@solidjs/web";
import {
  DEV,
  For,
  Repeat,
  Show,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  flush,
  onSettled,
  untrack,
} from "solid-js";

import { ErrorState } from "../feedback/ErrorState";
import { Skeleton } from "../feedback/Skeleton";
import { EmptyState } from "../feedback/states";
import { TICK } from "../form/base/parts";
import { Button } from "../foundation/Button";
import { ArrowDown, ArrowUp, Ellipsis } from "../icons";
import { Menu, type MenuItem } from "../overlay/Menu";
import { useText } from "../provider";
import { BLOCK, toBlocks, type Block } from "./blocks";
import { fitFigures, widerClass } from "./figures";
import { keepPlace } from "./place";
import { SelectionBar } from "./SelectionBar";
import { useDataText } from "./settings";

export type Direction = "ascending" | "descending";

export interface Sort {
  /** The id of a column. */
  column: string;
  direction: Direction;
}

export interface Column<T> {
  id: string;
  header: string;
  /**
   * What stands in the cell. Read `row()` where it is used, `name={row().name}`,
   * and not before: the elements then stay when the record is read again, and
   * with them the focus.
   */
  cell: (row: () => T) => JSX.Element;
  /** "end" for counts and lengths: their digits stand in one line. */
  align?: "end";
  /**
   * From 768 px on, as a class: "w-32"; w-36 for figures otherwise. The first
   * column takes what is left, and at least 15rem. What does not fit goes on a
   * second line, and a column of figures gets wider.
   */
  width?: string;
  /**
   * Its place on the phone, where a row is an entry of a list: the first column
   * is the title, one column stands at its right side (with large text
   * under it), and up to two are lines under it. The others are left out there, with
   * their totals: what somebody has to know belongs on the page of the record.
   */
  phone: "title" | "side" | "line" | "hidden";
  /** The API can sort by it. */
  canSort?: boolean;
}

export interface Selection<T> {
  /**
   * The rows that are ticked. The table takes out what is not on the page any
   * more, or cannot be ticked now: a filter would otherwise hide it, and bring it
   * back ticked later.
   */
  /** The keys of the rows that are ticked. */
  keys: ReadonlySet<string>;
  onChange: (keys: ReadonlySet<string>) => void;
  /** A row for which it says no has no tick box. */
  canSelect?: (row: T) => boolean;
  /**
   * The buttons for the rows that are ticked. They are off while another
   * question is being answered.
   *
   * `rows()` changes when the list is read again. A question before the action
   * takes a copy when it opens, `setAsking(untrack(rows))`, and both counts and
   * sends that: people have to get what they said yes to.
   */
  actions: (rows: () => T[]) => JSX.Element;
}

/** What the table needs of a query. useApiInfiniteQuery and useApiQuery fit. */
export interface TableQuery {
  /** The rows answer an earlier question: they are dimmed, and nothing can be done with them. */
  readonly isPrevious?: boolean;
  readonly error: unknown;
  refetch: () => unknown;
  readonly hasMore?: boolean;
  readonly isLoadingMore?: boolean;
  loadMore?: () => unknown;
}

export interface DataTableProps<T> {
  /** What the rows are, for a screen reader: "Reciters". */
  label: string;
  /** The first one names the row. Make the list once, not in the JSX. */
  columns: readonly Column<T>[];
  /** undefined until there is an answer. */
  rows: readonly T[] | undefined;
  query?: TableQuery;
  /** The screen's own words for the API's codes. */
  codes?: Record<string, string>;
  /** The id of the record: the row stays the same one as long as it does. */
  rowKey: (row: T) => string;
  /**
   * How the row is called in the names of its tick box and its menu. Two people
   * can have one name, so with what tells them apart: "Rina Akter,
   * rina@example.com".
   */
  rowName: (row: T) => string;
  /** The first cell becomes a link to it, and a press anywhere on the row follows it. */
  rowHref?: (row: T) => string | undefined;
  /** Without any entry the row has no menu. */
  rowActions?: (row: T) => MenuItem[];
  /** The row whose details stand beside the list. It is marked. */
  openKey?: string;
  selection?: Selection<T>;
  sort?: Sort;
  onSort?: (sort: Sort) => void;
  /** By the id of the column; `label` stands under the names. As the API added them up. */
  totals?: { label: string; cells: Record<string, () => JSX.Element> };
  /** When there is nothing yet: an EmptyState that says so and offers the first action. */
  empty?: JSX.Element;
  /** While something is searched for or filtered. Instead of `empty` it then offers to stop that. */
  onClearFilters?: () => void;
}

const CELL = "min-w-0 [overflow-wrap:anywhere] md:shrink-0 md:px-3 md:py-2.5";
/** In a table that is too wide the names stay in sight. */
const STICKY =
  "md:group-data-wide/table:sticky md:group-data-wide/table:z-1 md:group-data-wide/table:bg-inherit";
const PLACE = {
  name: "max-md:col-start-2 max-md:row-start-1",
  // With large text there is no room beside a name: it stands under it, like a line.
  side: "max-md:col-start-3 max-md:row-start-1 max-md:w-auto max-md:ps-3 max-md:text-end max-md:@max-[17rem]/list:col-span-2 max-md:@max-[17rem]/list:col-start-2 max-md:@max-[17rem]/list:row-start-auto max-md:@max-[17rem]/list:ps-0 max-md:@max-[17rem]/list:text-start",
  line: "max-md:col-span-2 max-md:col-start-2 max-md:w-auto max-md:text-small max-md:text-ink-2",
  hidden: "max-md:hidden",
};
const TICK_CELL = `max-md:col-start-1 max-md:row-span-3 max-md:row-start-1 max-md:-my-2.5 max-md:-ms-2 max-md:w-11 md:w-10 md:shrink-0 md:start-0 ${STICKY}`;
const MENU_CELL =
  "max-md:col-start-4 max-md:row-span-3 max-md:row-start-1 max-md:-my-2 max-md:-me-2 max-md:w-11 md:w-12 md:shrink-0 md:px-1.5 md:py-0.75";
const ROW = [
  "border-b border-line",
  "max-md:grid max-md:min-h-12 max-md:grid-cols-[auto_minmax(0,1fr)_fit-content(50%)_auto] max-md:content-center max-md:px-2 max-md:py-2.5",
  // Whole pixels, or the names that stay in sight cover some of the lines.
  "md:flex md:min-h-11",
].join(" ");
/** As wide as its columns, or as the place there is. */
const GROUP = "block md:w-max md:min-w-full";

/** The class of each cell of a column, put together once. */
interface Shape<T> {
  column: Column<T>;
  isTitle: boolean;
  class: string;
}

function shapeOf<T>(column: Column<T>, index: number, hasTicks: boolean): Shape<T> {
  const isTitle = index === 0;
  const isEnd = column.align === "end";
  return {
    column,
    isTitle,
    class: [
      CELL,
      PLACE[isTitle ? "name" : column.phone === "title" ? "line" : column.phone],
      isTitle
        ? `${column.width ?? "md:w-60"} max-md:w-auto md:grow md:group-data-wide/table:border-e md:group-data-wide/table:border-line ${STICKY} ${hasTicks ? "md:start-10" : "md:start-0"}`
        : (column.width ?? (isEnd ? "w-36" : "w-32")),
      isEnd ? `figures md:flex md:items-start md:justify-end md:text-end ${widerClass(index)}` : "",
    ].join(" "),
  };
}

/**
 * A list of records: a table, and on the phone the same rows under each other.
 *
 * The server sends the names of the columns and places for eight rows. Rows that
 * come again stay the elements they were, with the focus and the menu open on
 * them. Rows that no longer fit are shown dimmed until the next ones come.
 *
 * Laid out by us and not by the browser, which measures all rows of a table each
 * time one is added: with 2,000 rows that took ten times as long. The roles are
 * written out, because a table laid out otherwise can lose them.
 */
export function DataTable<T>(props: DataTableProps<T>): JSX.Element {
  const text = useText();
  const words = useDataText();
  const caption = createUniqueId();
  let table: HTMLTableElement | undefined;
  let box: HTMLDivElement | undefined;
  let head: HTMLTableSectionElement | undefined;
  let more: HTMLButtonElement | undefined;

  const hasTicks = createMemo(() => props.selection !== undefined);
  const shapes = createMemo(() => props.columns.map((c, i) => shapeOf(c, i, hasTicks())));
  const blocks = createMemo<Block<T>[] | undefined>(
    (before) => props.rows && toBlocks(props.rows, props.rowKey, before ?? []),
  );
  const rows = createMemo(() => blocks()?.flatMap((block) => block.rows));
  const count = (): number => rows()?.length ?? 0;
  const isEmpty = (): boolean => rows()?.length === 0 && !props.query?.hasMore;

  const isOld = (): boolean => props.query?.isPrevious === true;

  const canSelect = (row: T): boolean => props.selection?.canSelect?.(row) ?? true;
  const selectable = createMemo(() => (hasTicks() ? (rows() ?? []).filter(canSelect) : []));
  const picked = createMemo(() => {
    const keys = props.selection?.keys;
    return keys?.size ? selectable().filter((row) => keys.has(props.rowKey(row))) : [];
  });
  const toggle = (key: string, isOn: boolean): void => {
    const keys = new Set(props.selection?.keys);
    if (isOn) keys.add(key);
    else keys.delete(key);
    props.selection?.onChange(keys);
  };
  const pickShown = (): void => props.selection?.onChange(new Set(selectable().map(props.rowKey)));
  createEffect(
    () => ({ keys: props.selection?.keys, here: rows() ? selectable() : undefined }),
    ({ keys, here }) => {
      if (!keys?.size || !here) return;
      const can = new Set(untrack(() => here.map(props.rowKey)));
      const left = [...keys].filter((key) => can.has(key));
      if (left.length < keys.size) untrack(() => props.selection)?.onChange(new Set(left));
    },
  );
  if (DEV) {
    let warned = false;
    createEffect(
      () => {
        const names = (rows() ?? []).map((row) => props.rowName(row));
        return names.find((name, i) => names.indexOf(name) !== i);
      },
      (twice) => {
        if (twice === undefined || warned) return;
        warned = true;
        console.warn(
          `DataTable "${untrack(() => props.label)}": two rows are called "${twice}". Their tick ` +
            "boxes and menus sound the same. Give rowName the code as well.",
        );
      },
    );
  }

  /** Whether the columns need more room than there is; undefined until it was measured. */
  const [isWide, setWide] = createSignal<boolean>();
  onSettled(() => {
    const look = (): void => {
      if (box && head) setWide(head.offsetWidth > box.clientWidth);
    };
    const observer = new ResizeObserver(look);
    if (box) observer.observe(box);
    if (head) observer.observe(head);
    look();
    return () => observer.disconnect();
  });
  // Figures change without the rows: watched is what stands there. This runs
  // before the browser draws it.
  onSettled(() => {
    if (!table) return;
    const el = table;
    const fit = (): void =>
      fitFigures(
        el,
        untrack(() => props.columns),
        untrack(hasTicks) ? 1 : 0,
      );
    const observer = new MutationObserver(fit);
    observer.observe(el, { subtree: true, childList: true, characterData: true });
    // A tablet that is turned: the columns may have been entries of a phone's list.
    let width = el.clientWidth;
    const turned = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    turned.observe(el);
    fit();
    return () => {
      observer.disconnect();
      turned.disconnect();
    };
  });
  createEffect(
    () => count() > 0,
    (hasRows) => {
      if (!hasRows) return;
      return keepPlace(
        untrack(() => props.label),
        {
          groups: () => [...(table?.tBodies ?? [])],
          keyOf: (row) => placeOf(row)?.key,
          rowOf: (key) =>
            rowAt(untrack(() => rows()?.findIndex((row) => props.rowKey(row) === key)) ?? -1),
        },
      );
    },
  );
  /** There are no rows and none are on their way. */
  const hasNone = (): boolean => (rows() ? count() === 0 : hasFailed());
  const canScroll = (): boolean => isWide() === true && !hasNone();
  // How high the blocks are that the browser has not laid out yet.
  createEffect(
    () => blocks()?.some((block) => block.keys.length === BLOCK) ?? false,
    (hasFull) => {
      const full = hasFull && table?.querySelector<HTMLElement>("tbody.table-rows");
      if (!full) return;
      // One that is not in sight is only as high as we said, not as it will be.
      full.style.contentVisibility = "visible";
      table?.style.setProperty("--rows-height", `${full.offsetHeight}px`);
      full.style.contentVisibility = "";
    },
  );

  const rowAt = (index: number): HTMLTableRowElement | undefined =>
    table?.querySelectorAll<HTMLTableRowElement>("tbody > tr")[index];
  const focusRow = (row: HTMLTableRowElement | undefined, onLink = true): void => {
    if (!row) return;
    const link = onLink && row.querySelector<HTMLElement>("[data-row-link]");
    if (!link) row.tabIndex = -1;
    (link || row).focus({ preventScroll: true });
  };
  const nobodyHasFocus = (): boolean =>
    !document.activeElement || document.activeElement === document.body;

  /** How many rows there were when more were asked for. */
  let asked: number | undefined;
  /** The row that last had the focus, and its place. */
  let last: { key: string; index: number } | undefined;
  const placeOf = (target: EventTarget | null): { key: string; index: number } | undefined => {
    const row = (target as Element | null)?.closest?.("tbody > tr");
    if (!row || !table?.contains(row)) return undefined;
    const index = [...table.querySelectorAll("tbody > tr")].indexOf(row);
    const item = untrack(rows)?.[index];
    return item === undefined ? undefined : { key: untrack(() => props.rowKey(item)), index };
  };
  createEffect(rows, (now) => {
    if (!now) return;
    if (asked !== undefined && now.length > asked) {
      // The button is far below now, or gone. Reading goes on with the first new row.
      if (nobodyHasFocus() || document.activeElement === more) focusRow(rowAt(asked));
      asked = undefined;
    } else if (last && nobodyHasFocus()) {
      // Its row was decided and left the list. The one in its place comes next.
      const at = last;
      const index = untrack(() => now.findIndex((row) => props.rowKey(row) === at.key));
      // An entry of its open menu was made anew: the menu looks after that.
      if (index >= 0 && rowAt(index)?.querySelector("[aria-expanded=true]")) return;
      if (index < 0 || !rowAt(index)?.contains(document.activeElement)) {
        const next = rowAt(index < 0 ? Math.min(at.index, now.length - 1) : index);
        last = undefined;
        // The row itself, and not its link: Enter once more would open the next person.
        focusRow(next, index >= 0);
      }
    }
  });

  const hasFailed = (): boolean => props.query?.error != null;
  /** The last thing that failed was more rows, not the list. */
  const [moreFailed, setMoreFailed] = createSignal(false);
  createEffect(
    () => ({ isLoading: props.query?.isLoadingMore ?? false, error: props.query?.error }),
    (now, before) => {
      if (before?.isLoading && !now.isLoading) {
        setMoreFailed(now.error != null);
        if (now.error != null) asked = undefined;
      } else if (!now.isLoading && now.error !== before?.error) setMoreFailed(false);
    },
  );
  const loadMore = (): void => {
    asked = count();
    props.query?.loadMore?.();
  };
  /** While others are on their way the button keeps its place. */
  const hasMore = createMemo<boolean>((before) =>
    isOld() ? (before ?? false) : (props.query?.hasMore ?? false),
  );
  const refetch = (): void => void props.query?.refetch();

  /**
   * Presses what the name of the row is, a link or a button: a new tab with Ctrl, and what the
   * router does with a link.
   */
  const onRowClick = (e: MouseEvent): void => {
    if (e.defaultPrevented || e.button !== 0) return;
    const target = e.target as Element;
    if (target.closest("a, button, input, label, select, summary, textarea, [role=menu]")) return;
    // Somebody marks a text to copy it.
    if (!getSelection()?.isCollapsed) return;
    // A dialog of a row stands elsewhere, and its clicks come by here too.
    if (!table?.contains(target)) return;
    const name = target
      .closest("tbody > tr")
      ?.querySelector<HTMLElement>(':scope > th[scope="row"] :is(a, button:enabled)');
    if (!name) return;
    // What a button opens gives the focus back to where it was.
    if (name.tagName === "BUTTON") name.focus({ preventScroll: true });
    const { ctrlKey, metaKey, shiftKey } = e;
    name.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey }),
    );
  };

  const sortBy = (column: Column<T>): void => {
    const now = props.sort;
    const isTurned = now?.column === column.id && now.direction === "ascending";
    props.onSort?.({ column: column.id, direction: isTurned ? "descending" : "ascending" });
  };
  const sortable = createMemo(() =>
    props.onSort ? props.columns.filter((column) => column.canSort) : [],
  );
  const sortName = (sort: Sort | undefined): string => {
    const header = sort && props.columns.find((c) => c.id === sort.column)?.header;
    return header ? words.sortedBy(header, sort.direction) : words.sort;
  };

  return (
    <div class="min-w-0">
      <Show when={hasFailed() && rows() && !moreFailed()}>
        <div class="mb-4">
          <ErrorState error={props.query?.error} codes={props.codes} onRetry={refetch} stale />
        </div>
      </Show>
      <Show when={sortable().length > 0}>
        <div class="flex justify-end md:hidden print:hidden">
          <Menu
            label={sortName(props.sort)}
            variant="quiet"
            size="small"
            items={sortable().flatMap((column) =>
              (["ascending", "descending"] as const).map((direction) => ({
                label: sortName({ column: column.id, direction }),
                onSelect: () => props.onSort?.({ column: column.id, direction }),
              })),
            )}
          />
        </div>
      </Show>
      <div
        ref={box}
        role={canScroll() ? "region" : undefined}
        aria-labelledby={canScroll() ? caption : undefined}
        tabindex={canScroll() ? "0" : undefined}
        class={[
          "relative scroll-ps-72 max-md:@container/list border-t border-line max-md:-mx-2 md:border-t-0",
          // What stands in its place has a line of its own.
          { "max-md:border-t-0": hasNone() },
          isWide() !== false &&
            // Names of columns without a row under them are nothing to scroll for.
            (hasNone() ? "md:overflow-x-clip" : "overscroll-x-contain md:overflow-x-auto"),
        ]}
      >
        <table
          ref={table}
          role="table"
          aria-labelledby={caption}
          aria-busy={isOld() || (!rows() && !hasFailed()) ? "true" : undefined}
          data-list=""
          data-wide={isWide() && !hasNone() ? "" : undefined}
          class={[
            "opening-rows group/table block text-table transition-opacity delay-150",
            { "opacity-60": isOld() },
          ]}
          onClick={onRowClick}
          onFocusIn={(e) => {
            // The menu of a row stands elsewhere, and its row is still the last one.
            if (e.currentTarget.contains(e.target)) last = placeOf(e.target);
          }}
        >
          <caption id={caption} class="sr-only">
            {props.label}
          </caption>
          <thead
            ref={head}
            role="rowgroup"
            class={[
              GROUP,
              "bg-page max-md:sr-only",
              { "md:sticky md:top-(--top-bar-height,0px) md:z-2": isWide() === false },
            ]}
          >
            <tr role="row" class="flex items-end border-b border-line bg-page">
              <Show when={hasTicks()}>
                <th role="columnheader" class={[TICK_CELL, "max-md:hidden print:hidden"]}>
                  <Tick
                    label={words.selectShown(selectable().length)}
                    checked={picked().length > 0 && picked().length === selectable().length}
                    isPartly={picked().length > 0 && picked().length < selectable().length}
                    disabled={isOld() || selectable().length === 0}
                    onChange={(isOn) => {
                      if (isOn) pickShown();
                      else props.selection?.onChange(new Set());
                    }}
                  />
                </th>
              </Show>
              <For each={shapes()} keyed={(shape) => shape.column.id}>
                {(shape) => (
                  <th
                    role="columnheader"
                    scope="col"
                    aria-sort={
                      sortable().includes(shape().column)
                        ? props.sort?.column === shape().column.id
                          ? props.sort.direction
                          : "none"
                        : undefined
                    }
                    class={[shape().class, "text-start text-small font-medium text-ink-2"]}
                  >
                    <Show
                      when={sortable().includes(shape().column)}
                      fallback={shape().column.header}
                    >
                      <span class="md:hidden print:inline">{shape().column.header}</span>
                      <SortButton
                        column={shape().column}
                        direction={
                          props.sort?.column === shape().column.id
                            ? props.sort.direction
                            : undefined
                        }
                        onPress={() => sortBy(shape().column)}
                      />
                    </Show>
                  </th>
                )}
              </For>
              <Show when={props.rowActions}>
                <th role="columnheader" class={[MENU_CELL, "print:hidden"]}>
                  <span class="sr-only">{text.more}</span>
                </th>
              </Show>
            </tr>
          </thead>
          <Show
            when={rows()}
            fallback={
              <Show when={!hasFailed()}>
                <tbody aria-hidden="true" class={GROUP}>
                  <Repeat count={8}>
                    {(i) => (
                      <tr class={[ROW, "bg-page"]}>
                        <Show when={hasTicks()}>
                          <td class={TICK_CELL} />
                        </Show>
                        <For each={shapes()} keyed={(shape) => shape.column.id}>
                          {(shape) => (
                            <td class={shape().class}>
                              <span class="flex h-5.5 items-center">
                                <Skeleton
                                  class={
                                    shape().isTitle
                                      ? // Uneven, as names are.
                                        ["w-40", "w-52", "w-32"][i % 3]
                                      : shape().column.align === "end"
                                        ? "ms-auto w-16"
                                        : "w-20"
                                  }
                                />
                              </span>
                            </td>
                          )}
                        </For>
                        <Show when={props.rowActions}>
                          <td class={MENU_CELL} />
                        </Show>
                      </tr>
                    )}
                  </Repeat>
                </tbody>
              </Show>
            }
          >
            <For each={blocks()} keyed={(block) => block.id}>
              {(block) => (
                <tbody
                  role="rowgroup"
                  class={[GROUP, { "table-rows": block().keys.length === BLOCK }]}
                >
                  <For each={block().rows} keyed={props.rowKey}>
                    {(row) => (
                      <Row
                        table={props}
                        row={row}
                        shapes={shapes()}
                        canSelect={hasTicks() && canSelect(row())}
                        hasTicks={hasTicks()}
                        isOff={isOld()}
                        onToggle={toggle}
                      />
                    )}
                  </For>
                </tbody>
              )}
            </For>
            <Show when={count() > 0 && props.totals}>
              {(totals) => (
                <tfoot role="rowgroup" class={GROUP}>
                  <tr role="row" class={[ROW, "bg-page font-semibold"]}>
                    <Show when={hasTicks()}>
                      <td role="cell" class={[TICK_CELL, "print:hidden"]} />
                    </Show>
                    <For each={shapes()} keyed={(shape) => shape.column.id}>
                      {(shape) => (
                        <Show
                          when={!shape().isTitle}
                          fallback={
                            <th role="rowheader" scope="row" class={[shape().class, "text-start"]}>
                              {totals().label}
                            </th>
                          }
                        >
                          <TotalCell shape={shape()} total={totals().cells[shape().column.id]} />
                        </Show>
                      )}
                    </For>
                    <Show when={props.rowActions}>
                      <td role="cell" class={[MENU_CELL, "print:hidden"]} />
                    </Show>
                  </tr>
                </tfoot>
              )}
            </Show>
          </Show>
        </table>
      </div>
      <Show when={hasFailed() && !rows()}>
        <ErrorState error={props.query?.error} codes={props.codes} onRetry={refetch} />
      </Show>
      <Show when={!rows() && !hasFailed()}>
        <p class="animate-late py-2 text-small text-ink-2">{text.slow}</p>
      </Show>
      <Show when={hasFailed() && rows() && moreFailed()}>
        <div class="mt-4">
          <ErrorState error={props.query?.error} codes={props.codes} />
        </div>
      </Show>
      <div class="flex flex-wrap items-center gap-x-4">
        <Show when={rows() && hasMore()}>
          <Button
            ref={more}
            class="my-4 print:hidden"
            disabled={isOld()}
            busy={props.query?.isLoadingMore}
            onClick={loadMore}
          >
            {words.showMore}
          </Button>
        </Show>
        {/* Always there, so that what appears in it is read out. */}
        <div role="status" class={["min-w-0 grow", { "md:-mt-px": isEmpty() }]}>
          <Show when={isEmpty()}>
            <Show when={props.onClearFilters} fallback={props.empty}>
              <EmptyState
                text={words.noMatches}
                action={
                  <Button
                    onClick={() => {
                      last = undefined;
                      props.onClearFilters?.();
                    }}
                  >
                    {words.clearFilters}
                  </Button>
                }
              />
            </Show>
          </Show>
          <Show when={count() > 0}>
            <p class="figures min-h-9 py-2 text-small text-ink-2">
              {isOld() ? "" : hasMore() ? words.shown(count()) : words.allShown(count())}
            </p>
          </Show>
        </div>
      </div>
      <Show when={hasTicks()}>
        <SelectionBar
          count={picked().length}
          canPickMore={!isOld() && picked().length < selectable().length}
          isOff={isOld()}
          shown={selectable().length}
          onPickShown={pickShown}
          onClear={() => props.selection?.onChange(new Set())}
        >
          {untrack(() => props.selection)?.actions(picked)}
        </SelectionBar>
      </Show>
    </div>
  );
}

function Row<T>(props: {
  table: DataTableProps<T>;
  row: () => T;
  shapes: Shape<T>[];
  hasTicks: boolean;
  canSelect: boolean;
  /** It answers an earlier question. */
  isOff: boolean;
  onToggle: (key: string, isOn: boolean) => void;
}): JSX.Element {
  const words = useDataText();
  const key = (): string => props.table.rowKey(props.row());
  const isPicked = createMemo(
    () => props.canSelect && (props.table.selection?.keys.has(key()) ?? false),
  );
  const isOpen = createMemo(
    () => props.table.openKey !== undefined && props.table.openKey === key(),
  );
  const href = createMemo(() => props.table.rowHref?.(props.row()));
  return (
    <tr
      role="row"
      aria-current={isOpen() ? "true" : undefined}
      class={[ROW, "group/row", isPicked() || isOpen() ? "selected-row" : "bg-page"]}
    >
      <Show when={props.hasTicks}>
        <td role="cell" class={[TICK_CELL, "print:hidden"]}>
          <Show when={props.canSelect}>
            <Tick
              label={words.selectRow(props.table.rowName(props.row()))}
              checked={isPicked()}
              disabled={props.isOff}
              onChange={(isOn) => props.onToggle(key(), isOn)}
            />
          </Show>
        </td>
      </Show>
      <For each={props.shapes}>
        {(shape) =>
          shape.isTitle ? (
            <th role="rowheader" scope="row" class={`${shape.class} text-start font-normal`}>
              <Show when={href()} fallback={shape.column.cell(props.row)}>
                {(to) => (
                  <a
                    href={to()}
                    data-row-link=""
                    class="touch-target inline-flex max-w-full min-w-0 font-semibold hover:underline"
                  >
                    {shape.column.cell(props.row)}
                  </a>
                )}
              </Show>
            </th>
          ) : (
            <td role="cell" class={shape.class}>
              {shape.column.cell(props.row)}
            </td>
          )
        }
      </For>
      <Show when={props.table.rowActions}>
        {(actions) => (
          <td role="cell" class={[MENU_CELL, "print:hidden"]}>
            <RowMenu
              items={menuItems(actions()(props.row()), props.isOff)}
              name={props.table.rowName(props.row())}
            />
          </td>
        )}
      </Show>
    </tr>
  );
}

/** The menu may be open when another question is asked: it stays, and does nothing. */
const menuItems = (items: MenuItem[], isOff: boolean): MenuItem[] =>
  isOff ? items.map((item) => ({ ...item, disabled: true })) : items;

function RowMenu(props: { items: MenuItem[]; name: string }): JSX.Element {
  const words = useDataText();
  return (
    <Show when={props.items.length > 0}>
      <Menu label={words.rowActions(props.name)} icon={Ellipsis} iconOnly items={props.items} />
    </Show>
  );
}

function TotalCell<T>(props: {
  shape: Shape<T>;
  total: (() => JSX.Element) | undefined;
}): JSX.Element {
  // On the phone a line has no header over it, and a total needs one.
  const isLine = (): boolean => props.shape.column.phone !== "side";
  return (
    <td
      role="cell"
      class={[
        props.shape.class,
        {
          "max-md:flex max-md:justify-between max-md:gap-4": isLine() && props.total !== undefined,
          "max-md:hidden": !props.total,
        },
      ]}
    >
      <Show when={props.total}>
        {(total) => (
          <>
            <Show when={isLine()}>
              <span class="font-normal md:hidden print:hidden">{props.shape.column.header}</span>
            </Show>
            {total()()}
          </>
        )}
      </Show>
    </td>
  );
}

function SortButton<T>(props: {
  column: Column<T>;
  direction: Direction | undefined;
  onPress: () => void;
}): JSX.Element {
  const arrow = (): JSX.Element => (
    <Show when={props.direction}>
      {(direction) => (
        <Show when={direction() === "ascending"} fallback={<ArrowDown class="size-4" />}>
          <ArrowUp class="size-4" />
        </Show>
      )}
    </Show>
  );
  return (
    <button
      type="button"
      class={[
        "-mx-2 -my-1.5 inline-flex min-h-8 max-w-[calc(100%+1rem)] items-center gap-1 rounded-control px-2 text-start hover:bg-sunken hover:text-ink max-md:hidden print:hidden",
        // The arrow stands on the side where the words do not have to move for it.
        {
          "flex-row-reverse text-end": props.column.align === "end",
          "text-ink": !!props.direction,
        },
      ]}
      onClick={() => props.onPress()}
    >
      <span class="min-w-0">{props.column.header}</span>
      {arrow()}
    </button>
  );
}

/** A tick box that fills its cell, so that a press beside it does not open the row. */
function Tick(props: {
  label: string;
  checked: boolean;
  isPartly?: boolean;
  disabled?: boolean;
  onChange: (isOn: boolean) => void;
}): JSX.Element {
  let input: HTMLInputElement | undefined;
  createEffect(
    () => props.isPartly ?? false,
    (isPartly) => {
      if (input) input.indeterminate = isPartly;
    },
  );
  return (
    <label class="flex h-full min-h-11 w-11 justify-center pt-2.5 md:w-10">
      <input
        ref={input}
        type="checkbox"
        autocomplete="off"
        aria-label={props.label}
        checked={props.checked}
        disabled={props.disabled}
        class={[TICK, "rounded-cell"]}
        onChange={(e) => {
          const el = e.currentTarget;
          props.onChange(el.checked);
          // The page may have refused it, and it shows what the page says.
          flush();
          el.checked = props.checked;
          el.indeterminate = props.isPartly ?? false;
        }}
      />
    </label>
  );
}
