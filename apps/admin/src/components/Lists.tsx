import { createTranslator } from "@qp/ui";
import { DataProvider, type DataText } from "@qp/ui/data";
import type { JSX } from "@solidjs/web";

import { format } from "~/lib/i18n";

import { lists } from "./lists.en";

const t = createTranslator(lists);

const text: DataText = {
  shown: (count) => t("shown", { count: format.number(count) }),
  allShown: (count) => t("allShown", { count: format.number(count) }),
  showMore: t("showMore"),
  noMatches: t("noMatches"),
  clearFilters: t("clearFilters"),
  sort: t("sort"),
  sortedBy: (column, direction) => t(direction, { column }),
  selectRow: (row) => t("selectRow", { row }),
  rowActions: (row) => t("rowActions", { row }),
  selectShown: (count) => t("selectShown", { count: format.number(count) }),
  selected: (count) => t("selected", { count: format.number(count) }),
  clearSelection: t("clearSelection"),
  clearSearch: t("clearSearch"),
  filters: (count) =>
    count > 0 ? t("activeFilters", { count: format.number(count) }) : t("filters"),
  removeFilter: (filter) => t("removeFilter", { filter }),
  filterValue: (filter, value) => t("filterValue", { filter, value }),
  showList: t("showList"),
  field: t("field"),
  before: t("before"),
  after: t("after"),
  noValue: t("noValue"),
  hiddenChange: t("hiddenChange"),
  bulk: ({ done, unchanged, refused, unknown }) =>
    [
      done > 0 || unchanged === 0 ? t("bulkDone", { count: format.number(done) }) : "",
      unchanged > 0 ? t("bulkUnchanged", { count: format.number(unchanged) }) : "",
      refused > 0 ? t("bulkRefused", { count: format.number(refused) }) : "",
      unknown > 0 ? t("bulkUnknown", { count: format.number(unknown) }) : "",
    ]
      .filter(Boolean)
      .join(", "),
  bulkRest: ({ unchanged }) => t("bulkUnchanged", { count: format.number(unchanged) }),
  noAnswer: t("noAnswer"),
  retry: (count) => (count === 1 ? t("retryOne") : t("retry", { count: format.number(count) })),
};

/**
 * Goes around a page that has a table, filters or a list of changes, and gives
 * them this app's words. Not around the whole app: they load with the first page
 * that needs them.
 */
export function Lists(props: { children: JSX.Element }): JSX.Element {
  return <DataProvider text={text}>{props.children}</DataProvider>;
}
