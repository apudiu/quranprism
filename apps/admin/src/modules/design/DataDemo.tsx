// The lists of the kit. The answers are made up here.
import { ApiError } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import {
  BulkResult,
  DataTable,
  DiffList,
  FilterBar,
  tickedAfter,
  type BulkItem,
  type Column,
  type Sort,
} from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { Switch } from "@qp/ui/form";
import { Badge, Button, DateText, PersonName, Section } from "@qp/ui/foundation";
import { Confirm } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, onSettled, untrack } from "solid-js";

import { demoPart } from "~/lib/paths";

import { Sample, Tag, nothing, wait } from "./Sample";
import { SURAHS, words } from "./words.en";

const w = createTranslator(words);
const LANGUAGES = ["english", "persian", "bangla"] as const;
const STATES = ["isPublished", "isWaiting", "isRefused"] as const;
const READERS = [w("yusuf"), w("longName"), w("persianName"), w("banglaName")];
const HERE = demoPart("lists");
const failure = (): ApiError => new ApiError(500, {});

interface Recording {
  id: string;
  surah: string;
  number: string;
  reciter: string;
  language: (typeof LANGUAGES)[number];
  state: (typeof STATES)[number];
  size: number;
  added: string;
}

const nameOf = (r: Recording): string => `${r.surah}, ${r.number}`;

/** `day` stands for what others change meanwhile: the same recordings, other sizes. */
const recordingAt = (i: number, day: number): Recording => ({
  id: `r${i}`,
  surah: SURAHS[i % SURAHS.length] ?? "",
  number: String(i + 1).padStart(4, "0"),
  reciter: READERS[i % 4]!,
  language: LANGUAGES[i % 3]!,
  state: STATES[i % 7 === 3 ? 1 : i % 11 === 5 ? 2 : 0],
  size: [4.2, 118.05, 9.8, 1204.99][i % 4]! + (i % 10) + day * 1.11,
  added: `20${20 + (i % 7)}-${String((i % 12) + 1).padStart(2, "0")}-01`,
});

const Size = (props: { of: number }): JSX.Element => <>{props.of.toFixed(2)}</>;
const State = (props: { of: Recording["state"] }): JSX.Element => (
  <Badge tone={props.of === "isWaiting" ? "attn" : props.of === "isRefused" ? "danger" : undefined}>
    {w(props.of)}
  </Badge>
);

const PAGE = 50;

interface Query {
  q: string;
  language?: string;
  state?: string;
}

export function Full(): JSX.Element {
  const [query, setQuery] = createSignal<Query>({ q: "" });
  const [sort, setSort] = createSignal<Sort>({ column: "name", direction: "ascending" });
  const [rows, setRows] = createSignal<Recording[]>();
  const [total, setTotal] = createSignal(0);
  const [isPrevious, setPrevious] = createSignal(false);
  const [isLoadingMore, setLoadingMore] = createSignal(false);
  const [error, setError] = createSignal<unknown>();
  const [isSlow, setSlow] = createSignal(false);
  const [willFail, setWillFail] = createSignal(false);
  const [picked, setPicked] = createSignal<ReadonlySet<string>>(new Set());
  const [result, setResult] = createSignal<BulkItem[]>();
  const [isPublishing, setPublishing] = createSignal(false);
  /** Those the question is about: a copy, because the ticked rows change with the list. */
  const [asking, setAsking] = createSignal<Recording[]>([]);
  const [isAsking, setIsAsking] = createSignal(false);
  let day = 0;

  const all = (): Recording[] => {
    const { q, language, state } = untrack(query);
    const { column, direction } = untrack(sort);
    const list = Array.from({ length: 2000 }, (_, i) => recordingAt(i, day)).filter(
      (r) =>
        `${r.surah} ${r.number}`.toLowerCase().includes(q.toLowerCase()) &&
        (!language || r.language === language) &&
        (!state || r.state === state),
    );
    const value = (r: Recording): string | number =>
      column === "size" ? r.size : column === "added" ? r.added : r.number;
    const sign = direction === "ascending" ? 1 : -1;
    return list.sort((a, b) => (value(a) < value(b) ? -sign : value(a) > value(b) ? sign : 0));
  };
  let asked = 0;
  const ask = async (count = PAGE): Promise<void> => {
    const mine = ++asked;
    await wait(untrack(isSlow) ? 2500 : 250);
    if (mine !== asked) return;
    setPrevious(false);
    if (untrack(willFail)) {
      setWillFail(false);
      setError(failure());
      return;
    }
    const found = all();
    setError(undefined);
    setRows(found.slice(0, count));
    setTotal(found.length);
  };
  const askOther = (): void => {
    setPrevious(true);
    void ask();
  };
  onSettled(() => void ask());

  const clear = (): void => {
    setQuery({ q: "" });
    askOther();
  };
  const isFiltered = (): boolean => !!(query().q || query().language || query().state);

  const columns: Column<Recording>[] = [
    {
      id: "name",
      header: w("name"),
      phone: "title",
      canSort: true,
      cell: (row) => <PersonName name={row().surah} code={row().number} />,
    },
    {
      id: "reciter",
      header: w("reciter"),
      width: "w-64",
      phone: "line",
      cell: (row) => <bdi>{row().reciter}</bdi>,
    },
    {
      id: "language",
      header: w("language"),
      width: "w-28",
      phone: "line",
      cell: (row) => w(row().language),
    },
    {
      id: "added",
      header: w("added"),
      width: "w-32",
      phone: "hidden",
      canSort: true,
      cell: (row) => <DateText value={row().added} />,
    },
    {
      id: "size",
      header: w("size"),
      width: "w-32",
      align: "end",
      phone: "hidden",
      canSort: true,
      cell: (row) => <Size of={row().size} />,
    },
    {
      id: "state",
      header: w("state"),
      width: "w-40",
      phone: "side",
      cell: (row) => <State of={row().state} />,
    },
  ];

  const publish = async (ids: string[]): Promise<void> => {
    setPublishing(true);
    await wait(600);
    const known = untrack(rows) ?? [];
    const items: BulkItem[] = ids.map((id, i) => {
      const one = known.find((r) => r.id === id);
      const label = one ? nameOf(one) : id;
      // Every third is refused, and one is not answered; the last that is tried again goes through.
      if (i === 2) return { id, label, status: "unknown" };
      return i % 3 === 0 && ids.length > 1
        ? { id, label, status: "refused", text: w("incomplete") }
        : { id, label, status: i % 7 === 1 ? "unchanged" : "done" };
    });
    setPublishing(false);
    setResult(items);
    setPicked(tickedAfter(items));
  };

  return (
    <Section title={w("table")}>
      <div class="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Switch label={w("slowly")} checked={isSlow()} onChange={setSlow} />
        <Switch label={w("failing")} checked={willFail()} onChange={setWillFail} />
        <Button
          size="small"
          onClick={() => {
            day++;
            void ask(untrack(rows)?.length);
          }}
        >
          {w("reread")}
        </Button>
        <Button size="small" onClick={() => void ask(1950)}>
          {w("many")}
        </Button>
      </div>
      <Sample of="filterBar">
        <FilterBar
          label={w("find")}
          search={{
            label: w("nameOrNumber"),
            value: query().q,
            onSearch: (q) => {
              setQuery((now) => ({ ...now, q }));
              askOther();
            },
          }}
          filters={[
            {
              id: "language",
              label: w("language"),
              any: w("anyLanguage"),
              value: query().language,
              options: LANGUAGES.map((value) => ({ value, label: w(value) })),
            },
            {
              id: "state",
              label: w("state"),
              any: w("anyState"),
              value: query().state,
              options: STATES.map((value) => ({ value, label: w(value) })),
            },
          ]}
          onFilter={(id, value) => {
            setQuery((now) => ({ ...now, [id]: value }));
            askOther();
          }}
          onClear={clear}
        />
      </Sample>
      <Tag of="bulkResult" class="mt-6 mb-2" />
      <BulkResult
        items={result()}
        isRetrying={isPublishing()}
        onRetry={(ids) => void publish(ids)}
        onClose={() => setResult(undefined)}
        picked={picked()}
      />
      <Tag of="dataTable" class="mt-6 mb-2" />
      <DataTable
        label={w("recordings")}
        columns={columns}
        rows={rows()}
        rowKey={(r) => r.id}
        rowName={nameOf}
        rowHref={(r) => `${HERE}?recording=${r.id}`}
        rowActions={(r) => [
          { label: w("open"), href: `${HERE}?recording=${r.id}` },
          { label: w("checkOne"), onSelect: nothing },
        ]}
        query={{
          get isPrevious() {
            return isPrevious();
          },
          get error() {
            return error();
          },
          refetch: () => void ask(untrack(rows)?.length),
          get hasMore() {
            return (rows()?.length ?? 0) < total();
          },
          get isLoadingMore() {
            return isLoadingMore();
          },
          loadMore: () => {
            setLoadingMore(true);
            void ask((untrack(rows)?.length ?? 0) + PAGE).then(() => setLoadingMore(false));
          },
        }}
        sort={sort()}
        onSort={(next) => {
          setSort(next);
          askOther();
        }}
        selection={{
          keys: picked(),
          onChange: setPicked,
          canSelect: (r) => r.id !== "r2",
          actions: (chosen) => (
            <Button
              variant="primary"
              busy={isPublishing()}
              onClick={() => {
                setAsking(untrack(chosen));
                setIsAsking(true);
              }}
            >
              {w("publish")}
            </Button>
          ),
        }}
        totals={{ label: w("total"), cells: { size: () => <Size of={668_441.4} /> } }}
        empty={<EmptyState text={w("noRecording")} action={<Button>{w("addRecording")}</Button>} />}
        onClearFilters={isFiltered() ? clear : undefined}
      />
      <Confirm
        open={isAsking()}
        onOpenChange={setIsAsking}
        title={w("publishMany", { count: String(asking().length) })}
        text={w("publishText")}
        action={w("publish")}
        onConfirm={() => void publish(untrack(asking).map((r) => r.id))}
      />
    </Section>
  );
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august"] as const;

export function Wide(): JSX.Element {
  const [rows, setRows] = createSignal<Recording[]>();
  onSettled(() => void setRows(Array.from({ length: 8 }, (_, i) => recordingAt(i, 0))));
  const columns: Column<Recording>[] = [
    {
      id: "name",
      header: w("name"),
      phone: "title",
      cell: (row) => <PersonName name={row().surah} code={row().number} />,
    },
    ...MONTHS.map((month, i): Column<Recording> => ({
      id: month,
      header: w(month),
      width: "w-36",
      align: "end",
      phone: i === 7 ? "side" : "hidden",
      cell: (row) => <Size of={row().size} />,
    })),
  ];
  return (
    <Section title={w("wide")}>
      <Sample of="wideTable">
        <DataTable
          label={w("wide")}
          columns={columns}
          rows={rows()}
          rowKey={(r) => r.id}
          rowName={nameOf}
        />
      </Sample>
    </Section>
  );
}

export function Waiting(): JSX.Element {
  const columns: Column<Recording>[] = [
    { id: "name", header: w("name"), phone: "title", cell: (row) => row().surah },
    { id: "language", header: w("language"), phone: "line", cell: (row) => w(row().language) },
    { id: "added", header: w("added"), align: "end", phone: "side", cell: (row) => row().added },
  ];
  const shared = {
    label: w("recordings"),
    columns,
    rowKey: (r: Recording) => r.id,
    rowName: (r: Recording) => r.surah,
  };
  return (
    <Section title={w("waiting")}>
      <div class="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Sample of="tableLoading">
          <DataTable {...shared} rows={undefined} />
        </Sample>
        <div class="grid content-start gap-8">
          <Sample of="tableEmpty">
            <DataTable
              {...shared}
              rows={[]}
              empty={
                <EmptyState text={w("noRecording")} action={<Button>{w("addRecording")}</Button>} />
              }
            />
          </Sample>
          <Sample of="tableFailed">
            <DataTable
              {...shared}
              rows={undefined}
              query={{ error: failure(), refetch: nothing }}
            />
          </Sample>
        </div>
      </div>
    </Section>
  );
}

export function Changes(): JSX.Element {
  const changes = createMemo(() => [
    { id: "language", label: w("language"), before: w("english"), after: w("persian") },
    { id: "narrator", label: w("narrator"), before: null, after: w("yusuf") },
    { id: "source", label: w("source"), before: w("oldSource"), after: w("newSource") },
    {
      id: "recorded",
      label: w("recordedOn"),
      before: () => <DateText value="2019-04-01" />,
      after: () => <DateText value="2026-12-04" />,
    },
    { id: "contact", label: w("contact"), isHidden: true },
  ]);
  return (
    <Section title={w("changes")}>
      <Sample of="diffList">
        <DiffList label={w("changesOf")} changes={changes()} />
      </Sample>
    </Section>
  );
}
