import {
  completeTextCheck,
  countTextFindings,
  listTextFindings,
  type TextFindingCount,
  type TextFindingView,
  type TextVersionView,
} from "@qp/api-client";
import { useApiInfiniteQuery, useApiQuery } from "@qp/app/api-query";
import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState, Note, NotReady } from "@qp/ui/feedback";
import { Badge, Button, Section, type PageAction } from "@qp/ui/foundation";
import { Confirm, showToast } from "@qp/ui/overlay";
import { useLocation, useNavigate, useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createMemo, createSignal } from "solid-js";

import { Lists } from "~/components/Lists";
import { Loaded } from "~/components/Loaded";
import { Labelled } from "~/components/catalog/Labelled";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { useSurahs, useTextVersion } from "~/lib/catalog/texts";
import { format } from "~/lib/i18n";

import {
  KINDS,
  answerText,
  canAskFor,
  canGoTogether,
  patternText,
  placeText,
  q,
  questionHref,
  type Kind,
} from "./questions";

type Row = TextFindingCount & { id: string; kind: Kind };

const nameOf = (one: { kind: Kind; pattern: string }): JSX.Element => (
  <span class="block min-w-0">
    {q(`kinds.${one.kind}`)}
    <Show when={patternText(one)}>
      {(pattern) => (
        <span class="block text-small text-ink-2">
          <bdi>{pattern()}</bdi>
        </span>
      )}
    </Show>
  </span>
);

const kinds: Column<Row>[] = [
  { id: "kind", header: q("question"), cell: (row) => nameOf(row()), phone: "title" },
  {
    id: "open",
    header: q("open"),
    cell: (row) => <Labelled label={q("open")}>{format.number(row().open)}</Labelled>,
    align: "end",
    width: "w-28",
    phone: "side",
  },
  {
    id: "count",
    header: q("all"),
    cell: (row) => format.number(row().count),
    align: "end",
    width: "w-28",
    phone: "hidden",
  },
];

const findings: Column<TextFindingView>[] = [
  { id: "place", header: q("place"), cell: (row) => <bdi>{placeText(row())}</bdi>, phone: "title" },
  { id: "kind", header: q("question"), cell: (row) => nameOf(row()), width: "w-96", phone: "line" },
  {
    id: "answer",
    header: q("answer"),
    cell: (row) => (
      <span>
        <Show when={answerText(row())} fallback={<Badge tone="attn">{q("isOpen")}</Badge>}>
          {(answer) => <>{answer()}</>}
        </Show>
      </span>
    ),
    width: "w-60",
    phone: "side",
  },
  {
    id: "by",
    header: q("answeredBy"),
    cell: (row) => <bdi>{row().answered_by_name}</bdi>,
    width: "w-40",
    phone: "hidden",
  },
];

/** What is unclear in a file: by kind, and one by one (ADM-17). */
export default function QuestionsPage() {
  const params = useParams<{ id: string }>();
  const may = useMay();
  const [isEnding, setEnding] = createSignal(false);
  const version = useTextVersion(() => params.id);
  const complete = useApiMutation<string, TextVersionView>({
    mutationFn: (id) => completeTextCheck(id),
    permission: "edition:import_text",
    record: () => version.data,
    onSuccess: () => showToast(q("ended")),
  });
  const navigate = useNavigate();
  const back = (): string => `/texts/${params.id}`;
  const mayAnswer = (): boolean => may("edition:import_text");
  const actions = (): PageAction[] =>
    version.data?.state === "checking" && version.data.open_findings === 0 && mayAnswer()
      ? [{ label: q("end"), onSelect: () => void setEnding(true) }]
      : [];
  return (
    <Page
      title={q("title")}
      width="table"
      back={{ href: back(), label: q("toText") }}
      meta={
        <Show when={version.data?.findings}>
          {(all) => (
            <>
              {q("left", {
                open: format.number(version.data?.open_findings ?? 0),
                all: format.number(all()),
              })}
            </>
          )}
        </Show>
      }
      actions={actions()}
    >
      <Loaded query={version} back={<Button href="/texts">{q("toText")}</Button>}>
        {(data) => (
          <Show when={data().state !== "importing"} fallback={<NotReady text={q("notRead")} />}>
            <Show when={data().findings > 0} fallback={<EmptyState text={q("none")} />}>
              <Show
                when={data().state === "checking"}
                fallback={<Note tone="info">{q("over")}</Note>}
              >
                <p class="max-w-prose text-ink-2">{mayAnswer() ? q("intro") : q("noRight")}</p>
                <Show when={data().open_findings === 0 && mayAnswer()}>
                  <Note tone="success" class="mt-4">
                    {q("allAnswered")}
                  </Note>
                </Show>
              </Show>
              <Lists>
                <Kinds version={data()} mayAnswer={data().state === "checking" && mayAnswer()} />
                <OneByOne version={data().id} />
              </Lists>
            </Show>
            <Confirm
              open={isEnding()}
              onOpenChange={setEnding}
              title={q("endTitle")}
              text={q("endText")}
              action={q("end")}
              save={complete}
              codes={{
                findings_open: q("findingsOpen"),
                wrong_state: q("wrongState"),
                unknown_rules: q("unknownRules"),
              }}
              // oxlint-disable-next-line solid/reactivity -- runs for a press, and reads nothing after the wait
              onConfirm={async () => {
                const isDone = await complete.mutate(data().id);
                if (isDone) navigate(back());
                return isDone;
              }}
            />
          </Show>
        )}
      </Loaded>
    </Page>
  );
}

function Kinds(props: { version: TextVersionView; mayAnswer: boolean }): JSX.Element {
  const navigate = useNavigate();
  const counts = useApiQuery<Row[]>(() => {
    const { id } = props.version;
    return {
      queryKey: ["text-versions", id, "finding-counts"],
      queryFn: async ({ signal }) =>
        (await countTextFindings(id, { signal })).items.map((one) => ({
          ...one,
          kind: one.kind as Kind,
          id: `${one.kind} ${one.pattern}`,
        })),
    };
  });
  return (
    <Section title={q("kindsTitle")}>
      <DataTable
        label={q("kindsTitle")}
        columns={kinds}
        rows={counts.data}
        query={counts}
        rowKey={(one) => one.id}
        rowName={(one) => [q(`kinds.${one.kind}`), patternText(one)].filter(Boolean).join(", ")}
        // The API cannot be asked for a very long pattern: then the list below shows all of the kind.
        rowHref={({ kind, pattern }) =>
          canAskFor(pattern)
            ? questionHref(props.version.id, { kind, pattern, at: 0 })
            : `/texts/${props.version.id}/questions?kind=${kind}`
        }
        rowActions={(one) =>
          props.mayAnswer && one.open > 1 && canGoTogether(one)
            ? [
                {
                  label: q("togetherAll", { count: format.number(one.open) }),
                  onSelect: () =>
                    navigate(
                      `/texts/${props.version.id}/questions/together?${new URLSearchParams({
                        kind: one.kind,
                        pattern: one.pattern,
                      }).toString()}`,
                    ),
                },
              ]
            : []
        }
      />
    </Section>
  );
}

function OneByOne(props: { version: string }): JSX.Element {
  const location = useLocation();
  const navigate = useNavigate();
  const surahs = useSurahs();
  const set = createMemo(() => {
    const params = new URLSearchParams(location.search);
    const open = params.get("open");
    const surah = Number(params.get("surah"));
    return {
      kind: KINDS.find((one) => one === params.get("kind")),
      open: open === "true" || open === "false" ? open : undefined,
      surah: surah >= 1 && surah <= 114 ? surah : undefined,
    };
  });
  const change = (id: string, value: string | undefined): void => {
    const params = new URLSearchParams(location.search);
    if (value) params.set(id, value);
    else params.delete(id);
    navigate(`${location.pathname}?${params.toString()}`, { replace: true });
  };
  const clear = (): void => navigate(location.pathname, { replace: true });
  const list = useApiInfiniteQuery<TextFindingView>(() => {
    const { version } = props;
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const asked = { ...set() };
    return {
      queryKey: ["text-versions", version, "findings", asked],
      queryFn: ({ signal, offset }) =>
        listTextFindings(version, { limit: 50, offset, ...asked }, { signal }),
      keepPrevious: true,
    };
  });
  return (
    <Section title={q("listTitle")}>
      <FilterBar
        label={q("find")}
        filters={[
          {
            id: "open",
            label: q("state"),
            any: q("anyAnswer"),
            value: set().open,
            options: [
              { value: "true", label: q("isOpen") },
              { value: "false", label: q("answered") },
            ],
          },
          {
            id: "kind",
            label: q("kind"),
            any: q("anyKind"),
            value: set().kind,
            options: KINDS.map((value) => ({ value, label: q(`kinds.${value}`) })),
          },
          {
            id: "surah",
            label: q("surah"),
            any: q("anySurah"),
            value: set().surah === undefined ? undefined : String(set().surah),
            options: surahs.data?.map((one) => ({
              value: one.id,
              label: `${format.number(one.number)} ${one.name}`,
            })),
          },
        ]}
        onFilter={change}
        onClear={clear}
      />
      <DataTable
        label={q("listTitle")}
        columns={findings}
        rows={list.data}
        query={list}
        rowKey={(one) => one.id}
        rowName={(one) => `${placeText(one)}, ${q(`kinds.${one.kind}`)}`}
        rowHref={(one) =>
          questionHref(props.version, {
            kind: one.kind,
            pattern: one.pattern,
            surah: one.surah ?? undefined,
            finding: one.id,
          })
        }
        empty={<EmptyState text={q("noQuestions")} />}
        onClearFilters={
          set().kind !== undefined || set().open !== undefined || set().surah !== undefined
            ? clear
            : undefined
        }
      />
    </Section>
  );
}
