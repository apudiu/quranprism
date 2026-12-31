import { listAuditLog, type AuditEntry } from "@qp/api-client";
import { useApiInfiniteQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column, type Filter } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { DateText, OPENS_ROW, TimeText } from "@qp/ui/foundation";
import { useLocation, useNavigate } from "@solidjs/router";
import { Show, createMemo, createSignal } from "solid-js";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { t } from "~/lib/i18n";

import { Entry } from "./Entry";
import { ACTIONS, actionOf, actorOf, detailOf, subjectOf } from "./entry-words";
import { words } from "./messages.en";

const w = createTranslator(words);

/** What the address can say: /audit-log?group=… comes from the page of that group. */
const FILTERS = ["action", "user", "group", "by"] as const;
type FilterId = (typeof FILTERS)[number];

/** Who changed what, newest first (ADM-12, ADM-13). */
export default function AuditPage() {
  const location = useLocation();
  const navigate = useNavigate();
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

  /** What a filter by an id is called: any entry it lets through says it. */
  const nameIn = (
    id: string | undefined,
    of: "subject" | "actor",
    otherwise: "oneUser" | "oneGroup",
  ): string => {
    const found = log.data?.find(
      (entry) => entry[of === "actor" ? "actor_user_id" : "subject_id"] === id,
    );
    return (of === "actor" ? found?.actor_name : found?.subject_name) ?? w(otherwise);
  };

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
      valueLabel: nameIn(set().user, "subject", "oneUser"),
    },
    {
      id: "group",
      label: w("subject"),
      value: set().group,
      valueLabel: nameIn(set().group, "subject", "oneGroup"),
    },
    {
      id: "by",
      label: w("actor"),
      value: set().by,
      valueLabel: nameIn(set().by, "actor", "oneUser"),
    },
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
      header: w("subject"),
      cell: (row) => (
        <>
          <bdi>{subjectOf(row())}</bdi>
          <Show when={detailOf(row())}>
            {(detail) => (
              <span class="text-ink-2">
                {" · "}
                <bdi>{detail()}</bdi>
              </span>
            )}
          </Show>
        </>
      ),
      width: "w-72",
      phone: "line",
    },
    {
      id: "who",
      header: w("who"),
      cell: (row) => <bdi>{actorOf(row())}</bdi>,
      width: "w-44",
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
      <Entry entry={open()} open={isOpen()} onOpenChange={setIsOpen} />
    </Page>
  );
}
