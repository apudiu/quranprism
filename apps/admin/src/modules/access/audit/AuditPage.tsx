import {
  getUser,
  listAuditLog,
  listGroups,
  type AuditEntry,
  type GroupView,
  type UserView,
} from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column, type Filter } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { DateText, OPENS_ROW, TimeText } from "@qp/ui/foundation";
import { useLocation, useNavigate } from "@solidjs/router";
import { createMemo, createSignal } from "solid-js";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { useApiInfiniteQuery, useApiQuery } from "~/lib/api-query";
import { t } from "~/lib/i18n";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { Entry } from "./Entry";
import { ACTIONS, aboutOf, actionOf, actorOf } from "./entry-words";
import { words } from "./messages.en";

const w = createTranslator(words);

/** What the address can say: /audit-log?group=… comes from the page of that group. */
const FILTERS = ["action", "user", "group", "by"] as const;
type FilterId = (typeof FILTERS)[number];

/** Who changed what, newest first (ADM-12, ADM-13). */
export default function AuditPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const may = useMay();
  const [open, setOpen] = createSignal<AuditEntry>();
  const [isOpen, setIsOpen] = createSignal(false);

  const set = createMemo(() => {
    const params = new URLSearchParams(location.search);
    return Object.fromEntries(FILTERS.map((id) => [id, params.get(id) || undefined])) as Record<
      FilterId,
      string | undefined
    >;
  });
  const change = (id: string, value: string | undefined): void => {
    const params = new URLSearchParams(location.search);
    if (value) params.set(id, value);
    else params.delete(id);
    navigate(`${location.pathname}?${params.toString()}`, { replace: true });
  };
  const clear = (): void => navigate(location.pathname, { replace: true });
  const isFiltered = (): boolean => FILTERS.some((id) => set()[id] !== undefined);

  const log = useApiInfiniteQuery<AuditEntry>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const { action, user, group, by } = set();
    return {
      queryKey: ["audit-log", { action, user, group, by }],
      queryFn: ({ signal, offset }) =>
        listAuditLog(
          {
            limit: 50,
            offset,
            action,
            subject_type: user ? "user" : group ? "group" : undefined,
            subject_id: user ?? group,
            actor_user_id: by,
          },
          { signal },
        ),
      keepPrevious: true,
    };
  });

  // The log has ids of what was changed. These give them their names, for who may see them.
  const groups = useApiQuery<GroupView[]>(() => ({
    queryKey: ["groups", "all"],
    queryFn: ({ signal }) =>
      allOf((offset) => listGroups({ limit: LARGEST_PAGE, offset }, { signal })),
    enabled: may("group:view"),
  }));
  const nameOfGroup = (id: string): string | undefined =>
    groups.data?.find((group) => group.id === id)?.name;
  const person = (which: "user" | "by") =>
    useApiQuery<UserView>(() => {
      // oxlint-disable-next-line solid/reactivity -- as above
      const id = set()[which] ?? "";
      return {
        queryKey: ["users", id],
        queryFn: ({ signal }) => getUser(id, { signal }),
        enabled: id !== "" && may("user:view"),
      };
    });
  const user = person("user");
  const by = person("by");

  const filters = (): Filter[] => [
    {
      id: "action",
      label: w("action"),
      any: w("anyAction"),
      value: set().action,
      options: ACTIONS.map((value) => ({ value, label: actionOf(value) })),
    },
    {
      id: "user",
      label: w("subject"),
      value: set().user,
      valueLabel: user.data?.name ?? w("oneUser"),
    },
    {
      id: "group",
      label: w("subject"),
      value: set().group,
      valueLabel: nameOfGroup(set().group ?? "") ?? w("oneGroup"),
    },
    { id: "by", label: w("actor"), value: set().by, valueLabel: by.data?.name ?? w("oneUser") },
  ];

  const columns: Column<AuditEntry>[] = [
    {
      id: "action",
      header: w("action"),
      cell: (row) => (
        <button
          type="button"
          class={OPENS_ROW}
          onClick={() => {
            setOpen(row());
            setIsOpen(true);
          }}
        >
          {actionOf(row().action)}
        </button>
      ),
      phone: "title",
    },
    {
      id: "about",
      header: w("details"),
      cell: (row) => <bdi>{aboutOf(row(), nameOfGroup)}</bdi>,
      width: "w-64",
      phone: "line",
    },
    {
      id: "who",
      header: w("who"),
      cell: (row) => <bdi>{actorOf(row())}</bdi>,
      width: "w-64",
      phone: "line",
    },
    {
      id: "when",
      header: w("when"),
      cell: (row) => (
        <>
          <DateText value={row().created_at} /> <TimeText value={row().created_at} />
        </>
      ),
      width: "w-52",
      phone: "side",
    },
  ];

  return (
    <Page title={t("access.audit.title")} width="table">
      <Lists>
        <FilterBar label={w("find")} filters={filters()} onFilter={change} onClear={clear} />
        <DataTable
          label={t("access.audit.title")}
          columns={columns}
          rows={log.data}
          query={log}
          rowKey={(entry) => entry.id}
          // Many have the same name: the moment tells them apart.
          rowName={(entry) => `${actionOf(entry.action)}, ${entry.created_at}`}
          openKey={isOpen() ? open()?.id : undefined}
          empty={<EmptyState text={w("empty")} />}
          onClearFilters={isFiltered() ? clear : undefined}
        />
      </Lists>
      <Entry entry={open()} open={isOpen()} onOpenChange={setIsOpen} nameOfGroup={nameOfGroup} />
    </Page>
  );
}
