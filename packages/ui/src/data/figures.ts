import type { Column } from "./DataTable";

/** The classes that let a column of figures be wider than it was made for. */
const WIDER = [
  "md:min-w-(--figures-0,0px)",
  "md:min-w-(--figures-1,0px)",
  "md:min-w-(--figures-2,0px)",
  "md:min-w-(--figures-3,0px)",
  "md:min-w-(--figures-4,0px)",
  "md:min-w-(--figures-5,0px)",
  "md:min-w-(--figures-6,0px)",
  "md:min-w-(--figures-7,0px)",
  "md:min-w-(--figures-8,0px)",
  "md:min-w-(--figures-9,0px)",
  "md:min-w-(--figures-10,0px)",
  "md:min-w-(--figures-11,0px)",
];

export const widerClass = (index: number): string => WIDER[index % WIDER.length]!;

/** About how wide a figure is: all digits are the same, commas and points are narrow. */
const lengthOf = (text: string): number => {
  let length = 0;
  for (const c of text) length += /[\s,.'’]/.test(c) ? 0.45 : 1;
  return length;
};

/**
 * Makes each column of figures as wide as its longest one, so that none runs over
 * its neighbour. It never gets narrower again, or the list would move with every
 * answer. Only the longest is measured: asking for the place of a row that is not
 * in sight makes the browser lay it out.
 */
export function fitFigures(
  table: HTMLTableElement,
  columns: readonly Column<never>[],
  first: number,
): void {
  const rows = table.querySelectorAll<HTMLTableRowElement>(
    "tbody:not([aria-hidden]) > tr, tfoot > tr",
  );
  columns.forEach((column, index) => {
    if (column.align !== "end") return;
    let longest: HTMLElement | undefined;
    let length = 0;
    for (const row of rows) {
      const cell = row.children[first + index] as HTMLElement | undefined;
      const now = lengthOf(cell?.textContent ?? "");
      if (now > length) [longest, length] = [cell, now];
    }
    if (!longest) return;
    const has = longest.offsetWidth;
    longest.style.width = "max-content";
    longest.style.minWidth = "0px";
    const needed = longest.offsetWidth;
    longest.style.width = "";
    longest.style.minWidth = "";
    const name = `--figures-${index % WIDER.length}`;
    if (needed > has) table.style.setProperty(name, `${needed}px`);
  });
}
