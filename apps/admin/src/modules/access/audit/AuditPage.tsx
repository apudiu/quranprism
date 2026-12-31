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
import { useNames } from "./names";

const w = createTranslator(words);

/** What a page of its own sends here with its id, and what the API calls it. */
const SUBJECTS = {
  user: "user",
  group: "group",
  source: "source",
  permission: "permission_record",
  language: "language",
  translator: "translator",
  edition: "edition",
  text_version: "text_version",
  finding: "text_finding",
} as const;
type SubjectId = keyof typeof SUBJECTS;
const SUBJECT_IDS = Object.keys(SUBJECTS) as SubjectId[];

/** What the address can say: /audit-log?group=… comes from the page of that group. */
const FILTERS = ["action", "by", ...SUBJECT_IDS] as const;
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

  /** What it was sent here for: one thing, or none. */
  const about = createMemo(() => SUBJECT_IDS.find((id) => set()[id] !== undefined));

  const log = useApiInfiniteQuery<AuditEntry>(() => {
    const { action, by, ...ids } = set();
    const type = about();
    const asked = {
      action,
      actor_user_id: by,
      subject_type: type && SUBJECTS[type],
      subject_id: type && ids[type],
    };
    return {
      queryKey: ["audit-log", asked],
      queryFn: ({ signal, offset }) => listAuditLog({ limit: 50, offset, ...asked }, { signal }),
      keepPrevious: true,
    };
  });

  const nameOf = useNames(
    () => log.data ?? [],
    () => {
      const type = about();
      return type === undefined || type === "user" || type === "group" || type === "finding"
        ? undefined
        : SUBJECTS[type];
    },
  );

  /** What a filter by an id is called: any entry it lets through says it, or the catalog does. */
  const nameIn = (id: SubjectId | "by"): string | undefined => {
    const value = set()[id];
    if (value === undefined) return undefined;
    const isActor = id === "by";
    const found = log.data?.find(
      (entry) => entry[isActor ? "actor_user_id" : "subject_id"] === value,
    );
    // The API answers "" for a name that it does not know.
    if (id === "finding" && found) return subjectOf(found, nameOf);
    return (
      (isActor ? found?.actor_name : found?.subject_name || nameOf(value)?.name) ||
      w(id === "group" ? "oneGroup" : isActor || id === "user" ? "oneUser" : "oneThing")
    );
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
      id: about() ?? "user",
      label: w("subject"),
      value: set()[about() ?? "user"],
      valueLabel: nameIn(about() ?? "user"),
    },
    { id: "by", label: w("actor"), value: set().by, valueLabel: nameIn("by") },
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
          <bdi>{subjectOf(row(), nameOf)}</bdi>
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
      <Entry nameOf={nameOf} entry={open()} open={isOpen()} onOpenChange={setIsOpen} />
    </Page>
  );
}
