import type { JSX } from "@solidjs/web";
import { createContext, merge, useContext } from "solid-js";

export interface BulkCounts {
  done: number;
  unchanged: number;
  refused: number;
  /** No clear answer came. */
  unknown: number;
}

/**
 * The words of the lists. Apart from UiText, so that the pages before signing in
 * do not carry them.
 */
export interface DataText {
  /** Under a list, and read out when it changes: "50 shown", "All 73 shown". */
  shown: (count: number) => string;
  allShown: (count: number) => string;
  showMore: string;
  /** In place of the rows when a search or a filter finds none, and the button that ends it. */
  noMatches: string;
  clearFilters: string;

  /** On the phone, where a list has no headers to press. */
  sort: string;
  /** "Name, ascending" */
  sortedBy: (column: string, direction: "ascending" | "descending") => string;

  /** The names of the tick box and of the menu of a row. */
  selectRow: (row: string) => string;
  rowActions: (row: string) => string;
  /** "Select the 50 shown": never those that were not loaded. */
  selectShown: (count: number) => string;
  selected: (count: number) => string;
  clearSelection: string;

  clearSearch: string;
  /** The button on the phone: "Filters", "Filters (2)". */
  filters: (active: number) => string;
  removeFilter: (filter: string) => string;
  /** "Department: Sales" */
  filterValue: (filter: string, value: string) => string;
  /** Closes the filters on the phone: "Show the list". */
  showList: string;

  /** Over the columns of a list of changes. */
  field: string;
  before: string;
  after: string;
  /** Where a value was or is empty. */
  noValue: string;
  /** Instead of both values, where only the fact of a change may be known. */
  hiddenChange: string;

  /** What a call for many did: "38 done, 2 not done, 1 not confirmed". */
  bulk: (counts: BulkCounts) => string;
  /** Over those that were so already, when others were refused: "3 needed no change". */
  bulkRest: (counts: BulkCounts) => string;
  /** Under one that got no clear answer. */
  noAnswer: string;
  /** "Try the 2 again". 0 when none of them is ticked any more. */
  retry: (count: number) => string;
}

const DataContext = createContext<DataText>();

/** Goes around everything that uses @qp/ui/data. */
export function DataProvider(props: { text: DataText; children: JSX.Element }): JSX.Element {
  // The parts take the words once, and still speak the new language after a change.
  const text = merge(() => props.text);
  return <DataContext value={text}>{props.children}</DataContext>;
}

export const useDataText = (): DataText => useContext(DataContext);
