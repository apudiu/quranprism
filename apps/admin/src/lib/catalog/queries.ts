import {
  listCountryBlocks,
  listEditions,
  listPermissionRecords,
  type CountryBlockView,
  type EditionView,
  type PermissionRecordView,
} from "@qp/api-client";
import { useApiQuery, type ApiQuery } from "@qp/app/api-query";
import { createSignal, onCleanup } from "solid-js";

import { LARGEST_PAGE, allOf } from "~/lib/pages";

/** The API says that a permission ends in 60 days or less (ADM-16). */
export const ENDS_SOON = 60;

const todayInUtc = (): string => new Date().toISOString().slice(0, 10);

/**
 * The day in UTC. It is part of what is asked, so that a page which stays open over midnight asks
 * again: what was in force yesterday may not be today. Whether it is, only the API says.
 */
export function useUtcDay(): () => string {
  const [day, setDay] = createSignal(todayInUtc());
  const timer = setInterval(() => setDay(todayInUtc()), 60_000);
  onCleanup(() => clearInterval(timer));
  return day;
}

/** Every permission a Source ever had, the newest first. */
export function useRecordsOf(source: () => string | undefined): ApiQuery<PermissionRecordView[]> {
  const day = useUtcDay();
  return useApiQuery<PermissionRecordView[]>(() => {
    const id = source();
    return {
      queryKey: ["permission-records", { source: id }, day()],
      queryFn: async ({ signal }) => {
        const all = await allOf((offset) =>
          listPermissionRecords({ limit: LARGEST_PAGE, offset, source_id: id ?? "" }, { signal }),
        );
        return all.toSorted(
          (a, b) =>
            b.valid_from.localeCompare(a.valid_from) || b.created_at.localeCompare(a.created_at),
        );
      },
      enabled: id !== undefined,
    };
  });
}

/** All blocks there are: they are few, and every page that says "where" needs those of its Source and its Editions. */
export function useBlocks(isWanted = (): boolean => true): ApiQuery<CountryBlockView[]> {
  return useApiQuery<CountryBlockView[]>(() => ({
    queryKey: ["country-blocks"],
    queryFn: ({ signal }) =>
      allOf((offset) => listCountryBlocks({ limit: LARGEST_PAGE, offset }, { signal })),
    enabled: isWanted(),
  }));
}

/** Every permission that is in force today, of all Sources. */
export function useInForce(): ApiQuery<PermissionRecordView[]> {
  const day = useUtcDay();
  return useApiQuery<PermissionRecordView[]>(() => ({
    queryKey: ["permission-records", { status: "in_force" }, day()],
    queryFn: ({ signal }) =>
      allOf((offset) =>
        listPermissionRecords({ limit: LARGEST_PAGE, offset, status: "in_force" }, { signal }),
      ),
  }));
}

/** The Editions of a Source, to choose from and to name. Asked only for who may see them. */
export function useEditionsOf(
  source: () => string | undefined,
  isWanted: () => boolean,
): ApiQuery<EditionView[]> {
  return useApiQuery<EditionView[]>(() => {
    const id = source();
    return {
      queryKey: ["editions", { source_id: id }, "all"],
      queryFn: ({ signal }) =>
        allOf((offset) =>
          listEditions({ limit: LARGEST_PAGE, offset, source_id: id ?? "" }, { signal }),
        ),
      enabled: id !== undefined && isWanted(),
    };
  });
}
