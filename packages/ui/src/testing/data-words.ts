import type { DataText } from "../data/settings";

/** Words for tests, as in words.ts. */
export const dataWords: DataText = {
  shown: (count) => `${count} shown`,
  allShown: (count) => `All ${count} shown`,
  showMore: "Show more",
  noMatches: "Nothing matches.",
  clearFilters: "Clear all",
  sort: "Sort",
  sortedBy: (column, direction) => `${column}, ${direction}`,
  selectRow: (row) => `Select ${row}`,
  rowActions: (row) => `Actions for ${row}`,
  selectShown: (count) => `Select the ${count} shown`,
  selected: (count) => `${count} selected`,
  clearSelection: "Clear selection",
  clearSearch: "Clear the search",
  filters: (active) => (active ? `Filters (${active})` : "Filters"),
  removeFilter: (filter) => `Remove ${filter}`,
  filterValue: (filter, value) => `${filter}: ${value}`,
  showList: "Show the list",
  field: "Field",
  before: "Before",
  after: "After",
  noValue: "Nothing",
  hiddenChange: "Changed",
  bulk: ({ done, unchanged, refused, unknown }) =>
    [
      `${done} done`,
      unchanged && `${unchanged} unchanged`,
      refused && `${refused} not done`,
      unknown && `${unknown} not confirmed`,
    ]
      .filter(Boolean)
      .join(", "),
  bulkRest: ({ unchanged }) => `${unchanged} others`,
  noAnswer: "No answer.",
  retry: (count) => `Try the ${count} again`,
};
