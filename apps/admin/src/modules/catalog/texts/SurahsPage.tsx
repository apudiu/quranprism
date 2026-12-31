import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState, Note, NotReady } from "@qp/ui/feedback";
import { Badge, Button, type PageAction } from "@qp/ui/foundation";
import { useLocation, useNavigate, useParams } from "@solidjs/router";
import { Show, createMemo } from "solid-js";

import { Lists } from "~/components/Lists";
import { Loaded } from "~/components/Loaded";
import { Labelled } from "~/components/catalog/Labelled";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { isMade, useSurahs, useTextVersion } from "~/lib/catalog/texts";
import { format } from "~/lib/i18n";

import { canCompare, isOpen, nextToCompare, s, useSurahsOfText, type SurahRow } from "./surahs";

type Row = SurahRow & { name: string };

const FILTERS = ["open", "odd"] as const;

const columns: Column<Row>[] = [
  {
    id: "surah",
    header: s("surah"),
    cell: (row) => s("heading", { number: format.number(row().surah), name: row().name }),
    phone: "title",
  },
  {
    id: "state",
    header: s("state"),
    cell: (row) => (
      <>
        <Show
          when={!isOpen(row())}
          fallback={
            <Show when={row().verdict === "not_same"} fallback={s("open")}>
              <Badge tone="danger">{s("notSame")}</Badge>
            </Show>
          }
        >
          {s("same")}
        </Show>
        <Show when={row().same_as}>
          <span class="block text-small text-ink-2">{s("sameAs")}</span>
        </Show>
      </>
    ),
    width: "w-52",
    phone: "side",
  },
  {
    id: "odd",
    header: s("length"),
    cell: (row) => (
      <>
        <Labelled label={s("length")}>{format.number(row().letters)}</Labelled>
        <Show when={row().stands_out}>
          <span class="block">
            <Badge tone="attn">{s("standsOut")}</Badge>
          </span>
        </Show>
      </>
    ),
    align: "end",
    width: "w-44",
    phone: "line",
  },
  {
    id: "expected",
    header: s("expected"),
    cell: (row) => (
      <Labelled label={s("expected")}>{format.number(row().expected_letters)}</Labelled>
    ),
    align: "end",
    width: "w-28",
    phone: "line",
  },
  {
    id: "ayahs",
    header: s("ayahs"),
    cell: (row) => (
      <Labelled label={s("ayahs")}>
        {row().segment_count === row().ayah_count
          ? format.number(row().ayah_count)
          : s("ayahsInPassages", {
              ayahs: format.number(row().ayah_count),
              passages: format.number(row().segment_count),
            })}
      </Labelled>
    ),
    align: "end",
    width: "w-44",
    phone: "line",
  },
];

/** The 114 Surahs of a text: how long each is beside its Arabic, and which somebody has compared (S81). */
export default function SurahsPage() {
  const params = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const may = useMay();
  const version = useTextVersion(() => params.id);
  const isThere = (): boolean => version.data !== undefined && isMade(version.data);
  const surahs = useSurahsOfText(() => params.id, isThere);
  const names = useSurahs();
  const set = createMemo(() => {
    const show = new URLSearchParams(location.search).get("show");
    return FILTERS.find((one) => one === show);
  });
  const rows = createMemo((): Row[] | undefined =>
    surahs.data
      ?.filter((one) => (set() === "open" ? isOpen(one) : set() !== "odd" || one.stands_out))
      .map((one) => ({
        ...one,
        name: names.data?.find(({ number }) => number === one.surah)?.name ?? "",
      })),
  );
  const show = (value: string | undefined): void =>
    navigate(value ? `${location.pathname}?show=${value}` : location.pathname, { replace: true });
  const mayCompare = (): boolean =>
    version.data !== undefined && canCompare(version.data) && may("edition:import_text");
  const next = createMemo(() => nextToCompare(surahs.data ?? []));
  const actions = (): PageAction[] => {
    const one = next();
    return one && mayCompare()
      ? [{ label: s("next"), href: `/texts/${params.id}/surahs/${one.surah}` }]
      : [];
  };
  return (
    <Page
      title={s("title")}
      width="table"
      back={{ href: `/texts/${params.id}`, label: s("toText") }}
      meta={
        <Show when={surahs.data}>
          {(all) => (
            <>
              {s("done", {
                done: format.number(all().filter((one) => !isOpen(one)).length),
                all: format.number(all().length),
              })}
            </>
          )}
        </Show>
      }
      actions={actions()}
    >
      <Loaded query={version} back={<Button href="/texts">{s("toText")}</Button>}>
        {(data) => (
          <Show when={isMade(data())} fallback={<NotReady text={s("notYet")} />}>
            <p class="max-w-prose text-ink-2">
              {!canCompare(data()) ? s("over") : mayCompare() ? s("intro") : s("noRight")}
            </p>
            <Show when={surahs.data?.every((one) => !isOpen(one))}>
              <Note tone="success" class="my-4">
                {s("allDone")}
              </Note>
            </Show>
            <Lists>
              <FilterBar
                label={s("find")}
                filters={[
                  {
                    id: "show",
                    label: s("show"),
                    any: s("every"),
                    value: set(),
                    options: [
                      { value: "open", label: s("onlyOpen") },
                      { value: "odd", label: s("onlyOdd") },
                    ],
                  },
                ]}
                onFilter={(_, value) => show(value)}
                onClear={() => show(undefined)}
              />
              <DataTable
                label={s("title")}
                columns={columns}
                rows={rows()}
                query={surahs}
                rowKey={(one) => one.id}
                rowName={(one) => `${one.surah} ${one.name}`}
                rowHref={(one) => `/texts/${params.id}/surahs/${one.surah}`}
                empty={<EmptyState text={s("none")} />}
                onClearFilters={set() ? () => show(undefined) : undefined}
              />
            </Lists>
          </Show>
        )}
      </Loaded>
    </Page>
  );
}
