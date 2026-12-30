import { Show, createProjection, createSignal, flush } from "solid-js";
import { expect, it, onTestFinished, vi } from "vitest";

import { EmptyState } from "../feedback/states";
import { Button } from "../foundation/Button";
import { dataWords } from "../testing/data-words";
import { press, show, until } from "../testing/render";
import { DataProvider, DataTable, type Column, type DataTableProps, type Sort } from "./index";

interface Person {
  id: string;
  name: string;
  language: string;
  plays: string;
}

/** The same ids with other values in every column. */
const people = (count: number, word = "a", from = 0): Person[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i + from}`,
    name: `Name ${word}${i + from}`,
    language: `Language ${word}${i + from}`,
    plays: `${word}${i + from}.00`,
  }));

const columns: Column<Person>[] = [
  { id: "name", header: "Name", phone: "title", canSort: true, cell: (row) => <b>{row().name}</b> },
  { id: "language", header: "Language", phone: "line", cell: (row) => row().language },
  {
    id: "plays",
    header: "Plays",
    phone: "side",
    align: "end",
    canSort: true,
    cell: (row) => <i>{row().plays}</i>,
  },
];

function table(first: Person[] | undefined, more: Partial<DataTableProps<Person>> = {}) {
  const [rows, setRows] = createSignal(first);
  const [error, setError] = createSignal<unknown>(null);
  const [isPrevious, setPrevious] = createSignal(false);
  const [hasMore, setMore] = createSignal(false);
  const [isLoadingMore, setLoadingMore] = createSignal(false);
  const [keys, setKeys] = createSignal<ReadonlySet<string>>(new Set());
  const [isFiltered, setFiltered] = createSignal(false);
  const [sort, setSort] = createSignal<Sort>({ column: "name", direction: "ascending" });
  const refetch = vi.fn();
  const loadMore = vi.fn(() => void setLoadingMore(true));
  const onSort = vi.fn((next: Sort) => void setSort(next));
  const onClear = vi.fn();
  const act = vi.fn();
  const shown = show(() => (
    <DataProvider text={dataWords}>
      <DataTable
        label="Reciters"
        columns={columns}
        rows={rows()}
        rowKey={(p) => p.id}
        rowName={(p) => p.name}
        rowHref={(p) => `/people/${p.id}`}
        rowActions={(p) => [{ label: `Open ${p.name}`, onSelect: act }]}
        query={{
          get isPrevious() {
            return isPrevious();
          },
          get error() {
            return error();
          },
          get hasMore() {
            return hasMore();
          },
          get isLoadingMore() {
            return isLoadingMore();
          },
          refetch,
          loadMore,
        }}
        selection={{
          keys: keys(),
          onChange: setKeys,
          canSelect: (p) => p.id !== "p2",
          actions: (chosen) => (
            <Button onClick={() => act(chosen().map((p) => p.id))}>Publish</Button>
          ),
        }}
        sort={sort()}
        onSort={onSort}
        empty={<EmptyState text="Nobody works here yet." />}
        onClearFilters={isFiltered() ? onClear : undefined}
        {...more}
      />
    </DataProvider>
  ));
  const trs = () => [...shown.root.querySelectorAll<HTMLTableRowElement>("tbody > tr")];
  return {
    ...shown,
    trs,
    cells: () =>
      trs().map((tr) => [...tr.querySelectorAll("th, td")].slice(1, 4).map((c) => c.textContent)),
    setRows,
    setError,
    setPrevious,
    setMore,
    setLoadingMore,
    setKeys,
    setFiltered,
    keys,
    refetch,
    loadMore,
    onSort,
    onClear,
    act,
  };
}

const values = (list: Person[]) => list.map((p) => [p.name, p.language, p.plays]);
/** Lets what follows a change happen. */
const settle = async (): Promise<void> => {
  flush();
  await new Promise((done) => setTimeout(done, 20));
};

it("shows other values of the same rows, there and back, in the same elements", async () => {
  const t = table(people(23));
  await settle();
  const before = t.trs();
  for (const word of ["b", "a", "c", "a"]) {
    t.setRows(people(23, word));
    await settle();
    expect(t.cells()).toEqual(values(people(23, word)));
    expect(t.trs()).toEqual(before);
    expect(t.trs().every((tr, i) => tr === before[i])).toBe(true);
    expect(t.trs()[3]!.querySelector("a")!.getAttribute("href")).toBe("/people/p3");
    expect(t.trs()[3]!.querySelector("input")!.getAttribute("aria-label")).toBe(
      `Select Name ${word}3`,
    );
  }
});

it("does so when the rows are the same objects, changed in place, as a query hands them in", async () => {
  const [answer, setAnswer] = createSignal(people(12));
  const store = createProjection<{ data: Person[] }>(() => ({ data: answer() }), { data: [] });
  const { root } = show(() => (
    <DataProvider text={dataWords}>
      <DataTable
        label="Reciters"
        columns={columns}
        rows={store.data}
        rowKey={(p) => p.id}
        rowName={(p) => p.name}
      />
    </DataProvider>
  ));
  const cells = () =>
    [...root.querySelectorAll("tbody > tr")].map((tr) =>
      [...tr.querySelectorAll("th, td")].map((c) => c.textContent),
    );
  await settle();
  for (const list of [people(12, "b"), people(5, "c", 3), people(12), people(12, "b").reverse()]) {
    setAnswer(list);
    await settle();
    expect(cells()).toEqual(values(list));
  }
});

it("keeps the focus, the ticks and the open menu when it is read again and when more is shown", async () => {
  const t = table(people(50));
  t.setMore(true);
  await settle();
  const button = t.named("button", "Actions for Name a7");
  button.focus();
  press(button, "ArrowDown");
  // Its focus must not be taken for one that was lost, when an entry gets another name.
  await until(() => expect(document.activeElement?.textContent).toBe("Open Name a7"));
  t.setKeys(new Set(["p1", "p7"]));
  const row = t.trs()[7]!;
  t.setRows(people(50, "b"));
  await settle();
  expect(document.querySelector("[role=menuitem]")?.textContent).toBe("Open Name b7");
  t.setRows(people(100, "c"));
  await settle();
  expect(document.querySelector("[role=menuitem]")?.textContent).toBe("Open Name c7");
  expect(t.trs()[7]).toBe(row);
  expect(row.querySelector("input")!.checked).toBe(true);
  expect(t.trs()).toHaveLength(100);
  expect(document.body.textContent).toContain("2 selected");
});

it("a link that has the focus keeps it when its row moves within its place or others come before it", async () => {
  const t = table(people(5));
  await settle();
  const link = t.trs()[3]!.querySelector("a")!;
  link.focus();
  t.setRows([...people(1, "new", 90), ...people(5, "b")]);
  await settle();
  expect(t.cells()).toEqual(values([...people(1, "new", 90), ...people(5, "b")]));
  expect(document.activeElement).toBe(link);
});

it("the rows after one that left, and those that changed places, stay the elements they were", async () => {
  const t = table(people(6));
  await settle();
  const [, , two, three, four] = t.trs();
  t.setRows(people(6, "b").filter((p) => p.id !== "p1"));
  await settle();
  expect(t.trs().slice(1, 4)).toEqual([two, three, four]);
  expect(t.trs()[1] === two && t.trs()[2] === three && t.trs()[3] === four).toBe(true);
  expect(t.cells()).toEqual(values(people(6, "b").filter((p) => p.id !== "p1")));
});

it("goes to the first new row after Show more, unless the person went elsewhere", async () => {
  const t = table(people(10));
  t.setMore(true);
  await settle();
  const more = t.named<HTMLButtonElement>("button", "Show more");
  more.focus();
  more.click();
  await settle();
  expect(t.loadMore).toHaveBeenCalledOnce();
  expect(more.getAttribute("aria-disabled") ?? String(more.disabled)).toBe("true");
  t.setLoadingMore(false);
  t.setRows(people(20));
  await settle();
  expect(document.activeElement).toBe(t.trs()[10]!.querySelector("a"));

  more.focus();
  more.click();
  const elsewhere = t.trs()[1]!.querySelector("a")!;
  elsewhere.focus();
  t.setLoadingMore(false);
  t.setRows(people(30));
  await settle();
  expect(document.activeElement).toBe(elsewhere);
});

it("goes to the next row when the one with the focus was decided and left", async () => {
  const t = table(people(4));
  await settle();
  t.trs()[1]!.querySelector("a")!.focus();
  t.setRows(people(4).filter((p) => p.id !== "p1"));
  await settle();
  // The row, not its link: Enter once more must not open somebody.
  expect(document.activeElement).toBe(t.trs()[1]);
  expect(t.trs()[1]!.textContent).toContain("Name a2");
  t.trs()[2]!.querySelector("a")!.focus();
  t.setRows(people(3).filter((p) => p.id !== "p1"));
  await settle();
  expect(document.activeElement).toBe(t.trs()[1]);
});

it("goes to the next row when the menu that was open went with its row", async () => {
  const t = table(people(4));
  await settle();
  const button = t.named("button", "Actions for Name a1");
  button.focus();
  press(button, "ArrowDown");
  await until(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"));
  t.setRows(people(4).filter((p) => p.id !== "p1"));
  await until(() => expect(document.activeElement).toBe(t.trs()[1]));
});

it("does not take the focus from where a person went on to", async () => {
  const t = table(people(4));
  await settle();
  t.trs()[1]!.querySelector("a")!.focus();
  const other = document.body.appendChild(document.createElement("button"));
  other.focus();
  t.setRows(people(1));
  await settle();
  expect(document.activeElement).toBe(other);
});

it("is a table to a screen reader, with the order it is in", async () => {
  const t = table(people(3));
  await settle();
  expect(document.getElementById(t.$("table").getAttribute("aria-labelledby")!)?.textContent).toBe(
    "Reciters",
  );
  const heads = [...t.root.querySelectorAll("thead th[scope=col]")];
  expect(heads.map((h) => h.getAttribute("aria-sort"))).toEqual(["ascending", null, "none"]);
  expect(t.trs()[0]!.querySelector("th")!.getAttribute("role")).toBe("rowheader");
  t.named("th button", "Name").click();
  expect(t.onSort).toHaveBeenLastCalledWith({ column: "name", direction: "descending" });
  await settle();
  t.named("th button", "Name").click();
  expect(t.onSort).toHaveBeenLastCalledWith({ column: "name", direction: "ascending" });
  t.named("th button", "Plays").click();
  expect(t.onSort).toHaveBeenLastCalledWith({ column: "plays", direction: "ascending" });
  await settle();
  expect(heads.map((h) => h.getAttribute("aria-sort"))).toEqual(["none", null, "ascending"]);
});

it("can be put in order on the phone, where there are no headers", async () => {
  const t = table(people(3));
  await settle();
  t.named("button", "Name, ascending").click();
  await until(() => expect(document.querySelectorAll("[role=menuitem]")).toHaveLength(4));
  const item = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (el) => el.textContent === "Plays, descending",
  )!;
  item.focus();
  press(item, "Enter");
  await until(() =>
    expect(t.onSort).toHaveBeenCalledWith({ column: "plays", direction: "descending" }),
  );
});

it("loads, fails, has nothing, or finds nothing", async () => {
  const t = table(undefined);
  await settle();
  expect(t.$("table").getAttribute("aria-busy")).toBe("true");
  expect(t.$("tbody").getAttribute("aria-hidden")).toBe("true");
  expect(t.trs()).toHaveLength(8);

  t.setError("No connection.");
  await settle();
  expect(t.trs()).toHaveLength(0);
  expect(t.$("table").getAttribute("aria-busy")).toBeNull();
  expect(t.$("[role=alert]").textContent).toContain("No connection.");
  t.named("button", "Try again").click();
  expect(t.refetch).toHaveBeenCalledOnce();

  t.setError(null);
  t.setRows([]);
  await settle();
  expect(document.querySelector("[role=alert]")).toBeNull();
  expect(t.$("[role=status]").textContent).toBe("Nobody works here yet.");
  t.setFiltered(true);
  await settle();
  expect(t.$("[role=status]").textContent).toContain("Nothing matches.");
  t.named("button", "Clear all").click();
  expect(t.onClear).toHaveBeenCalledOnce();
});

it("an answer to an earlier question is dimmed and busy, one that could not be renewed says so", async () => {
  const t = table(people(3));
  t.setPrevious(true);
  await settle();
  expect(t.$("table").getAttribute("aria-busy")).toBe("true");
  expect(t.$("table").className).toContain("opacity-60");
  t.setPrevious(false);
  t.setError("No connection.");
  await settle();
  expect(t.trs()).toHaveLength(3);
  expect(t.$("[role=alert]").compareDocumentPosition(t.$("table"))).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

it("says below the rows that more could not be loaded, and Show more tries again", async () => {
  const t = table(people(10));
  t.setMore(true);
  await settle();
  t.named("button", "Show more").click();
  await settle();
  t.setError("No connection.");
  t.setLoadingMore(false);
  await settle();
  expect(t.trs()).toHaveLength(10);
  expect(t.$("[role=alert]").compareDocumentPosition(t.$("table"))).toBe(
    Node.DOCUMENT_POSITION_PRECEDING,
  );
  t.named("button", "Show more").click();
  expect(t.loadMore).toHaveBeenCalledTimes(2);
});

it("ticks rows, those that can be, and acts only on those that are on the page", async () => {
  const t = table(people(5));
  await settle();
  expect(t.trs()[2]!.querySelector("input")).toBeNull();
  expect(t.trs()[2]!.querySelectorAll("th, td")).toHaveLength(5);
  // Not simply the first ones.
  t.setKeys(new Set(["p4", "p1"]));
  await settle();
  t.named("button", "Publish").click();
  expect(t.act).toHaveBeenLastCalledWith(["p1", "p4"]);
  t.setKeys(new Set<string>());
  await settle();
  t.named<HTMLInputElement>("input", "Select Name a1").click();
  await settle();
  const all = t.named<HTMLInputElement>("thead input", "Select the 4 shown");
  expect([...t.keys()]).toEqual(["p1"]);
  expect([all.checked, all.indeterminate]).toEqual([false, true]);
  all.click();
  await settle();
  expect([...t.keys()].sort()).toEqual(["p0", "p1", "p3", "p4"]);
  expect([all.checked, all.indeterminate]).toEqual([true, false]);
  t.setRows(people(2));
  await settle();
  expect(document.body.textContent).toContain("2 selected");
  t.named("button", "Publish").click();
  expect(t.act).toHaveBeenLastCalledWith(["p0", "p1"]);
  const clear = t.named("button", "Clear selection");
  clear.focus();
  clear.click();
  await settle();
  expect([...t.keys()]).toEqual([]);
  expect(document.activeElement?.getAttribute("role")).toBe("status");
});

it("offers nothing on rows of an earlier question, also not in an open menu", async () => {
  const t = table(people(5));
  await settle();
  t.setKeys(new Set(["p1"]));
  await settle();
  const button = t.named("button", "Actions for Name a3");
  button.focus();
  press(button, "ArrowDown");
  await until(() => expect(document.activeElement?.getAttribute("role")).toBe("menuitem"));
  t.setPrevious(true);
  await settle();
  const boxes = [...t.root.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
  expect(boxes).toHaveLength(5);
  expect(boxes.every((box) => box.disabled)).toBe(true);
  press(t.$("[role=menuitem]"), "Enter");
  const publish = t.named("button", "Publish");
  expect(publish.matches(":disabled")).toBe(true);
  publish.click();
  expect(t.act).not.toHaveBeenCalled();
  t.setPrevious(false);
  await settle();
  expect(boxes.some((box) => box.disabled)).toBe(false);
  publish.click();
  expect(t.act).toHaveBeenCalledWith(["p1"]);
});

it("does not offer to tick all that are shown while they answer an earlier question", async () => {
  const t = table(people(5));
  await settle();
  t.setKeys(new Set(["p1"]));
  await settle();
  const offer = () => t.root.textContent.includes("Select the 4 shown");
  expect(offer()).toBe(true);
  t.setPrevious(true);
  await settle();
  expect(offer()).toBe(false);
  t.setPrevious(false);
  await settle();
  expect(offer()).toBe(true);
});

it("has nothing to press on paper", async () => {
  const t = table(people(3), { totals: { label: "Total", cells: { plays: () => "9.00" } } });
  t.setMore(true);
  t.setKeys(new Set(["p1"]));
  await settle();
  const controls = [...t.root.querySelectorAll("button, input, select")];
  expect(controls.length).toBeGreaterThan(8);
  expect(controls.filter((el) => !el.closest(".print\\:hidden")).map((el) => el.outerHTML)).toEqual(
    [],
  );
});

it("forgets a tick that the next answer does not show, or that cannot be ticked now", async () => {
  const t = table(people(5));
  await settle();
  t.setKeys(new Set(["p0", "p1", "p2"]));
  await settle();
  // p2 has no tick box.
  expect([...t.keys()]).toEqual(["p0", "p1"]);
  t.setPrevious(true);
  await settle();
  expect([...t.keys()]).toEqual(["p0", "p1"]);
  t.setRows(people(3, "b", 1));
  t.setPrevious(false);
  await settle();
  expect([...t.keys()]).toEqual(["p1"]);
  t.setRows(people(5));
  await settle();
  expect(t.trs()[0]!.querySelector("input")!.checked).toBe(false);
  // Nothing is known yet: it is not taken for gone.
  t.setRows(undefined);
  await settle();
  expect([...t.keys()]).toEqual(["p1"]);
});

it("shows a tick only where the page took it", async () => {
  const onChange = vi.fn();
  const t = table(people(3), {
    selection: { keys: new Set(["p0"]), onChange, actions: () => <></> },
  });
  await settle();
  const box = t.named<HTMLInputElement>("input", "Select Name a1");
  box.click();
  expect(onChange).toHaveBeenCalledWith(new Set(["p0", "p1"]));
  expect(box.checked).toBe(false);
  const all = t.named<HTMLInputElement>("thead input", "Select the 3 shown");
  all.click();
  expect([all.checked, all.indeterminate]).toEqual([false, true]);
});

it("says in development that two rows sound the same", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  table(people(3), { rowName: () => "Rina Akter" });
  await settle();
  expect(warn).toHaveBeenCalledOnce();
  expect(warn.mock.calls[0]![0]).toContain('two rows are called "Rina Akter"');
  warn.mockRestore();
});

it("shows a record once that comes twice", async () => {
  const t = table([...people(3), ...people(2)]);
  await settle();
  expect(t.cells()).toEqual(values(people(3)));
});

/** jsdom lays nothing out: a digit is 10 px here, and a column 144. */
function withWidths(): void {
  const spy = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.style.width === "max-content") return (this.textContent?.length ?? 0) * 10 + 24;
    const wider = /--figures-\d+/.exec(this.className)?.[0];
    const table = this.closest("table");
    return Math.max(144, wider && table ? parseFloat(table.style.getPropertyValue(wider)) || 0 : 0);
  });
  onTestFinished(() => spy.mockRestore());
}

it("makes a column of figures as wide as its longest one, also a total or a later one", async () => {
  withWidths();
  const long = "−99,91,23,45,678.90";
  const t = table(people(3), {
    totals: { label: "Total", cells: { plays: () => <span>{long}</span> } },
  });
  await settle();
  const width = () => t.$("table").style.getPropertyValue("--figures-2");
  expect(width()).toBe(`${long.length * 10 + 24}px`);
  // Only its column, and it does not jump back.
  expect(t.$("table").style.getPropertyValue("--figures-1")).toBe("");
  const longer = `${long}00`;
  t.setRows([{ ...people(1)[0]!, plays: longer }]);
  await settle();
  expect(width()).toBe(`${longer.length * 10 + 24}px`);
  t.setRows(people(3));
  await settle();
  expect(width()).toBe(`${longer.length * 10 + 24}px`);
  for (const cell of t.root.querySelectorAll("tr > :nth-child(4)")) {
    expect(cell.className).toContain("md:min-w-(--figures-2,0px)");
    expect(cell.className).toContain("w-36");
    // On the right, and one that is too long would go over the left edge.
    expect(cell.className).toContain("md:justify-end");
    expect(cell.className).toContain("figures");
  }
});

it("measures its figures again when it gets another width, and only then", async () => {
  let turn!: () => void;
  const Real = globalThis.ResizeObserver;
  vi.stubGlobal(
    "ResizeObserver",
    class extends Real {
      constructor(look: ResizeObserverCallback) {
        super(look);
        this.look = () => look([], this);
      }
      look: () => void;
      override observe(el: Element): void {
        if (el.matches("table")) turn = this.look;
      }
    },
  );
  const width = vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(568);
  // On the phone a figure has all the room it needs.
  const room = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(0);
  onTestFinished(() => {
    vi.unstubAllGlobals();
    room.mockRestore();
    width.mockRestore();
  });
  const t = table(people(3));
  await settle();
  const wider = () => t.$("table").style.getPropertyValue("--figures-2");
  expect(wider()).toBe("");
  room.mockImplementation(function (this: HTMLElement) {
    return this.style.width === "max-content" ? 190 : 144;
  });
  turn();
  expect(wider()).toBe("");
  width.mockReturnValue(1_096);
  turn();
  expect(wider()).toBe("190px");
});

it("keeps the names beside the tick boxes in sight in a wide table", async () => {
  const t = table(people(1));
  await settle();
  expect(t.trs()[0]!.querySelector("td")!.className).toContain("md:start-0");
  expect(t.trs()[0]!.querySelector("th")!.className).toContain("md:start-10");
});

it("measures ten rows as they will be, not as high as was said of those not in sight", async () => {
  const spy = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.style.contentVisibility === "visible" ? 880 : 420;
  });
  const t = table(people(25));
  await settle();
  spy.mockRestore();
  expect(t.$("table").style.getPropertyValue("--rows-height")).toBe("880px");
  expect(t.$("tbody").style.contentVisibility).toBe("");
});

it("goes back to the row that was in sight, and starts a new visit at the top", async () => {
  const at = vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
  // It scrolls, and what comes in sight then moves everything again.
  const by = vi.fn(() => void setTimeout(() => window.dispatchEvent(new Event("scroll"))));
  vi.stubGlobal("scrollBy", by);
  onTestFinished(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const end = vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(9_000);
  /** Each row is `height` high, with `above` rows over the top of the window. */
  const lay = (height: number, above: number): void => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const trs = [...document.querySelectorAll("tbody > tr")];
      const rows = this.matches("tbody") ? [...this.children] : [this];
      const top = (trs.indexOf(rows[0]!) - above) * height;
      return { top, bottom: top + rows.length * height } as DOMRect;
    });
  };
  const scroll = async (y: number): Promise<void> => {
    at.mockReturnValue(y);
    window.dispatchEvent(new Event("scroll"));
    await new Promise((done) => setTimeout(done, 40));
  };
  const visit = (label = "People") => {
    const [isHere, setHere] = createSignal(true);
    show(() => (
      <DataProvider text={dataWords}>
        <Show when={isHere()}>
          <DataTable
            label={label}
            columns={columns}
            rows={people(60)}
            rowKey={(p) => p.id}
            rowName={(p) => p.name}
          />
        </Show>
      </DataProvider>
    ));
    return () => {
      setHere(false);
      flush();
    };
  };
  lay(40, 30);
  let leave = visit();
  await settle();
  await scroll(1_200);
  leave();
  // The same pixel shows other rows now.
  at.mockReturnValue(0);
  lay(60, 25);
  leave = visit();
  await settle();
  await scroll(1_200);
  await new Promise((done) => setTimeout(done, 150));
  expect(by.mock.calls).toEqual(Array.from({ length: 6 }, () => [0, 5 * 60]));
  leave();
  // Another address, or another list at this one, has a place of its own.
  const back = async (label?: string, after = 0): Promise<void> => {
    by.mockClear();
    at.mockReturnValue(0);
    lay(60, 10);
    leave = visit(label);
    await new Promise((done) => setTimeout(done, after));
    await settle();
    await scroll(1_200);
  };
  const here = location.href;
  history.replaceState(null, "", "?language=french");
  await back();
  expect(by).not.toHaveBeenCalled();
  leave();
  history.replaceState(null, "", here);
  await back("Languages");
  expect(by).not.toHaveBeenCalled();
  leave();
  // Somebody who scrolls there later is no router.
  await back(undefined, 1_050);
  expect(by).not.toHaveBeenCalled();
  leave();
  // A link leads to the top, and somebody scrolls.
  by.mockClear();
  at.mockReturnValue(0);
  lay(60, 10);
  leave = visit();
  await settle();
  await scroll(200);
  await scroll(1_200);
  expect(by).not.toHaveBeenCalled();
  leave();
  end.mockRestore();
});

it("a press on the row follows its link, one on a control or a marked text does not", async () => {
  const t = table(people(3));
  await settle();
  const follow = vi.fn((e: Event) => e.preventDefault());
  t.trs()[1]!.querySelector("a")!.addEventListener("click", follow);
  t.trs()[1]!.querySelectorAll<HTMLElement>("td")[1]!.click();
  expect(follow).toHaveBeenCalledOnce();
  t.trs()[1]!
    .querySelectorAll<HTMLElement>("td")[1]!
    .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
  expect(follow).toHaveBeenCalledTimes(2);
  expect((follow.mock.calls[1]![0] as MouseEvent).ctrlKey).toBe(true);
  follow.mockClear();
  t.trs()[1]!.querySelector("input")!.click();
  t.trs()[1]!.querySelector<HTMLElement>("button")!.click();
  const folded = document.createElement("details");
  folded.innerHTML = "<summary>All figures</summary>";
  t.trs()[1]!.querySelectorAll("td")[1]!.append(folded);
  folded.querySelector("summary")!.click();
  expect(follow).not.toHaveBeenCalled();
  folded.remove();
  getSelection()!.selectAllChildren(t.trs()[1]!);
  t.trs()[1]!.querySelectorAll<HTMLElement>("td")[1]!.click();
  expect(follow).not.toHaveBeenCalled();
  getSelection()!.removeAllRanges();
});

it("a press on the row presses its name, where that is a button", async () => {
  const open = vi.fn();
  const t = table(people(3), {
    rowHref: undefined,
    columns: [
      {
        id: "name",
        header: "Name",
        phone: "title",
        cell: (row) => (
          <button
            type="button"
            data-name=""
            disabled={row().id === "p2"}
            onClick={() => open(row().id)}
          >
            {row().name}
          </button>
        ),
      },
      { id: "language", header: "Language", phone: "line", cell: () => <span>French</span> },
    ],
  });
  await settle();
  const press = (n: number, what: string): void =>
    t.trs()[n]!.querySelector<HTMLElement>(what)!.click();
  press(1, "td:nth-of-type(2)");
  expect(open).toHaveBeenCalledOnce();
  // What it opens gives the focus back to the name.
  expect(document.activeElement).toBe(t.trs()[1]!.querySelector("[data-name]"));
  press(1, "[data-name]");
  expect(open).toHaveBeenCalledTimes(2);
  press(1, "input");
  const off = t.trs().find((row) => row.querySelector("[data-name]:disabled"));
  off?.querySelector<HTMLElement>("td:nth-of-type(2)")!.click();
  expect(off).toBeDefined();
  expect(open).toHaveBeenCalledTimes(2);
});

it("marks the row whose details stand beside the list", async () => {
  const t = table(people(3), { openKey: "p1" });
  await settle();
  const marked = t.trs().filter((row) => row.getAttribute("aria-current") === "true");
  expect(marked).toHaveLength(1);
  expect(marked[0]!.textContent).toContain(people(3).find((one) => one.id === "p1")!.name);
  expect(marked[0]!.className).toContain("selected-row");
});

it("has a line of totals under the columns, and none without rows", async () => {
  const t = table(people(3), {
    totals: { label: "Total", cells: { plays: () => <span>−5.00</span> } },
  });
  await settle();
  const cells = [...t.root.querySelectorAll("tfoot tr > *")].map((c) => c.textContent);
  expect(cells).toEqual(["", "Total", "", "−5.00", ""]);
  t.setRows([]);
  await settle();
  expect(t.root.querySelector("tfoot")).toBeNull();
});

it("names the totals on the phone that stand on a line of their own", async () => {
  const t = table(people(1), {
    totals: { label: "Total", cells: { language: () => <>3 languages</>, plays: () => <>5.00</> } },
  });
  await settle();
  const [, , language, plays] = t.root.querySelectorAll("tfoot tr > *");
  expect(language!.textContent).toBe("Language3 languages");
  expect(plays!.textContent).toBe("5.00");
});

it("says how many are shown", async () => {
  const t = table(people(50));
  t.setMore(true);
  await settle();
  const said = () => t.$("[role=status] p").textContent;
  expect(said()).toBe("50 shown");
  // Another question is on its way: nobody knows how many there are.
  t.setPrevious(true);
  t.setMore(false);
  await settle();
  expect(said()).toBe("");
  expect(t.named<HTMLButtonElement>("button", "Show more").disabled).toBe(true);
  t.setPrevious(false);
  await settle();
  expect(said()).toBe("All 50 shown");
  expect(t.root.textContent).not.toContain("Show more");
});
