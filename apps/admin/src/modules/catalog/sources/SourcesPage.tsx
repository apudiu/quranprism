import {
  listPermissionRecords,
  listSources,
  type PermissionRecordView,
  type SourceView,
} from "@qp/api-client";
import { useApiInfiniteQuery, useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState, Note, Skeleton } from "@qp/ui/feedback";
import { Badge, Button, DateText } from "@qp/ui/foundation";
import { Plus } from "@qp/ui/icons";
import { showToast } from "@qp/ui/overlay";
import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createMemo, createSignal } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { PermissionState, SourceState } from "~/components/catalog/State";
import { useMay } from "~/lib/account";
import {
  USES,
  allowedNow,
  blockedIn,
  isNowhere,
  permissionStanding,
  whereOf,
  type Grant,
  type Use,
} from "~/lib/catalog/allowed";
import { ENDS_SOON, useBlocks, useInForce, useUtcDay } from "~/lib/catalog/queries";
import { c, endsText, scopeText, whereText } from "~/lib/catalog/text";
import { format, t } from "~/lib/i18n";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { SourceForm } from "./SourceForm";
import { words } from "./messages.en";

const w = createTranslator(words);
const STATES = ["proposed", "approved", "refused", "withdrawn"] as const;

/** The publishers, with what each allows today, and what ends soon (ADM-16). */
export default function SourcesPage() {
  const may = useMay();
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = createSignal("");
  const [isAdding, setAdding] = createSignal(false);
  const set = createMemo(() => {
    const params = new URLSearchParams(location.search);
    return {
      isEnding: params.get("show") === "ending",
      state: STATES.find((state) => state === params.get("state")),
    };
  });
  const change = (id: string, value: string | undefined): void => {
    const params = new URLSearchParams(location.search);
    if (value) params.set(id, value);
    else params.delete(id);
    navigate(`${location.pathname}?${params.toString()}`, { replace: true });
  };
  const clear = (): void => {
    setSearch("");
    navigate(location.pathname, { replace: true });
  };
  const day = useUtcDay();
  const ending = useApiQuery<number>(() => ({
    queryKey: ["permission-records", { ending: ENDS_SOON }, day(), "count"],
    queryFn: async ({ signal }) =>
      (await listPermissionRecords({ ending_within: ENDS_SOON, limit: 1 }, { signal })).total,
  }));

  return (
    <Page
      title={t("catalog.sources.title")}
      width="table"
      actions={
        may("source:create")
          ? [{ label: w("add"), icon: Plus, onSelect: () => void setAdding(true) }]
          : []
      }
    >
      <Lists>
        <Show when={ending.error}>
          {(error) => (
            <div class="mb-4">
              <ErrorNotice
                message={w("endingFailed")}
                error={error()}
                onRetry={() => ending.refetch()}
              />
            </div>
          )}
        </Show>
        <Show
          when={set().isEnding}
          fallback={
            <>
              <Show when={ending.data}>
                {(count) => (
                  <Note tone="attn" class="mb-6" wide>
                    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <p>
                        {count() === 1
                          ? w("endingOne")
                          : w("endingMany", { count: format.number(count()) })}
                      </p>
                      <Button size="small" onClick={() => change("show", "ending")}>
                        {w("showEnding")}
                      </Button>
                    </div>
                  </Note>
                )}
              </Show>
              <FilterBar
                label={w("find")}
                search={{
                  label: w("search"),
                  value: search(),
                  onSearch: (q) => setSearch(q.trim()),
                }}
                filters={[
                  {
                    id: "state",
                    label: w("state"),
                    any: w("anyState"),
                    value: set().state,
                    options: STATES.map((value) => ({ value, label: c(`sourceStates.${value}`) })),
                  },
                ]}
                onFilter={change}
                onClear={clear}
              />
              <AllSources
                search={search()}
                state={set().state}
                onClear={clear}
                onAdd={() => setAdding(true)}
              />
            </>
          }
        >
          <FilterBar
            label={w("find")}
            filters={[
              { id: "show", label: w("show"), value: "ending", valueLabel: w("onlyEnding") },
            ]}
            onFilter={change}
            onClear={clear}
          />
          <Ending onClear={clear} />
        </Show>
      </Lists>
      <SourceForm
        open={isAdding()}
        onOpenChange={setAdding}
        onSaved={(source) => {
          showToast(w("created"));
          // Its permissions and the decision come next.
          navigate(`/sources/${source.id}`);
        }}
      />
    </Page>
  );
}

function AllSources(props: {
  search: string;
  state: SourceView["state"] | undefined;
  onClear: () => void;
  onAdd: () => void;
}): JSX.Element {
  const may = useMay();
  const inForce = useInForce();
  const blocks = useBlocks();
  const sources = useApiInfiniteQuery<SourceView>(() => {
    const asked = { search: props.search || undefined, state: props.state };
    return {
      queryKey: ["sources", asked],
      queryFn: ({ signal, offset }) => listSources({ limit: 50, offset, ...asked }, { signal }),
      keepPrevious: true,
    };
  });
  const bySource = createMemo(() => Map.groupBy(inForce.data ?? [], (one) => one.source_id));
  const columns: Column<SourceView>[] = [
    { id: "name", header: w("name"), cell: (row) => <bdi>{row().name}</bdi>, phone: "title" },
    {
      id: "allowed",
      header: w("allowedToday"),
      cell: (row) => (
        <Show
          when={inForce.data && blocks.data}
          fallback={
            // Not "nothing", which would be an answer.
            <Show when={inForce.error ?? blocks.error} fallback={<Skeleton class="w-32" />}>
              {c("notKnown")}
            </Show>
          }
        >
          {(all) => (
            <AllowedCell
              grants={allowedNow(row(), bySource().get(row().id) ?? [], {
                blocked: blockedIn(all(), { source: row().id }),
              })}
            />
          )}
        </Show>
      ),
      width: "w-96",
      phone: "line",
    },
    {
      id: "kind",
      header: w("kind"),
      cell: (row) => c(`kinds.${row().kind}`),
      width: "w-52",
      phone: "hidden",
    },
    {
      id: "state",
      header: w("state"),
      cell: (row) => <SourceState source={row()} />,
      width: "w-40",
      phone: "side",
    },
  ];
  return (
    <DataTable
      label={t("catalog.sources.title")}
      columns={columns}
      rows={sources.data}
      query={sources}
      rowKey={(source) => source.id}
      rowName={(source) => `${source.name}, ${source.slug}`}
      rowHref={(source) => `/sources/${source.id}`}
      empty={
        <EmptyState
          text={w("empty")}
          action={
            <Show when={may("source:create")}>
              <Button onClick={() => props.onAdd()}>{w("add")}</Button>
            </Show>
          }
        />
      }
      onClearFilters={props.search || props.state ? props.onClear : undefined}
    />
  );
}

/** The uses in a word each, and whether any of them has a limit that its page names. */
function AllowedCell(props: { grants: ReadonlyMap<Use, Grant[]> }): JSX.Element {
  // What is blocked in each of its countries is allowed nowhere, whatever is in force.
  const counts = createMemo(() =>
    USES.map((use) => ({
      use,
      grants: (props.grants.get(use) ?? []).filter(({ where }) => !isNowhere(where)),
    })).filter(({ grants }) => grants.length > 0),
  );
  const isLimited = (): boolean =>
    counts().some(({ grants }) =>
      grants.every(
        ({ record, where }) =>
          !record.whole_source ||
          !where.isEverywhere ||
          where.except.length > 0 ||
          record.only_while_text_is_latest,
      ),
    );
  return (
    <Show when={counts().length > 0} fallback={<span class="text-ink-2">{w("nothing")}</span>}>
      {counts()
        .map(({ use }) => c(`usesShort.${use}`))
        .join(", ")}
      <Show when={isLimited()}>
        <span class="block text-small text-ink-2">{w("withLimits")}</span>
      </Show>
    </Show>
  );
}

interface EndingRow {
  id: string;
  record: PermissionRecordView;
  source: SourceView | undefined;
}

/** "2026-12-31" and so many days. */
function dayAfter(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** What nothing allows any more within 60 days, the soonest first. */
function Ending(props: { onClear: () => void }): JSX.Element {
  const day = useUtcDay();
  const rows = useApiQuery<EndingRow[]>(() => ({
    queryKey: ["permission-records", { ending: ENDS_SOON }, day()],
    queryFn: async ({ signal }) => {
      const records = await allOf((offset) =>
        listPermissionRecords(
          { limit: LARGEST_PAGE, offset, ending_within: ENDS_SOON },
          { signal },
        ),
      );
      // A permission holds only the id of its Source.
      const sources =
        records.length === 0
          ? []
          : await allOf((offset) => listSources({ limit: LARGEST_PAGE, offset }, { signal }));
      return records
        .toSorted((a, b) => (a.days_left ?? 0) - (b.days_left ?? 0))
        .map((record) => ({
          id: record.id,
          record,
          source: sources.find((one) => one.id === record.source_id),
        }));
    },
  }));
  const columns: Column<EndingRow>[] = [
    {
      id: "source",
      header: w("source"),
      cell: (row) => <bdi>{row().source?.name ?? row().record.source_slug}</bdi>,
      phone: "title",
    },
    {
      id: "what",
      header: w("whatEnds"),
      cell: (row) => {
        const { record } = row();
        const uses = (): string =>
          USES.filter((use) => record.ending.some((one) => one.use === use))
            .map((use) => c(`usesShort.${use}`))
            .join(", ");
        const isHeld = (): boolean => permissionStanding(record, row().source) === "held";
        return (
          <>
            {uses()}
            <span class="block text-small text-ink-2">
              {scopeText(record)}, {whereText(whereOf(record, []), true)}
            </span>
            <Show when={isHeld()}>
              <PermissionState standing="held" />
            </Show>
          </>
        );
      },
      width: "w-96",
      phone: "line",
    },
    {
      id: "last",
      header: w("lastDay"),
      cell: (row) => <DateText value={dayAfter(day(), row().record.days_left ?? 0)} />,
      width: "w-36",
      phone: "line",
    },
    {
      id: "left",
      header: w("left"),
      cell: (row) => <Badge tone="attn">{endsText(row().record.days_left ?? 0)}</Badge>,
      width: "w-44",
      phone: "side",
    },
  ];
  return (
    <>
      <DataTable
        label={w("onlyEnding")}
        columns={columns}
        rows={rows.data}
        query={rows}
        rowKey={(row) => row.id}
        rowName={(row) => `${row.source?.name ?? row.record.source_slug}, ${row.id}`}
        rowHref={(row) => `/sources/${row.record.source_id}/permissions/${row.id}`}
        empty={
          <EmptyState
            text={w("noEnding")}
            action={<Button onClick={() => props.onClear()}>{w("back")}</Button>}
          />
        }
      />
      <p class="mt-3 text-small text-ink-3">{c("utc")}</p>
    </>
  );
}
