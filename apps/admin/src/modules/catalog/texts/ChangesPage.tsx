import {
  compareTextVersions,
  getEdition,
  listTextChanges,
  type EditionView,
  type SegmentView,
  type TextChange,
  type TextComparison,
  type TextPiece,
} from "@qp/api-client";
import { useApiInfiniteQuery, useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState, Note, SkeletonLines } from "@qp/ui/feedback";
import { Button, Section } from "@qp/ui/foundation";
import { useLocation, useNavigate, useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Match, Show, Switch, createMemo } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Lists } from "~/components/Lists";
import { Loaded } from "~/components/Loaded";
import { Labelled } from "~/components/catalog/Labelled";
import { Page } from "~/components/Page";
import { ayahText, useSurahs, written } from "~/lib/catalog/texts";
import { format } from "~/lib/i18n";

import { Arabic, AyahHead } from "./Ayahs";
import { Exact } from "./Raw";
import { words } from "./changes.en";

const w = createTranslator(words);
const KINDS = ["spoken", "text", "notes"] as const;

type Count = TextComparison["total"] & { id: string; name: string };
type Change = TextChange & { id: string };

const figure = (id: (typeof KINDS)[number], phone: Column<Count>["phone"]): Column<Count> => ({
  id,
  header: w(id),
  cell: (row) => <Labelled label={w(id)}>{format.number(row()[id])}</Labelled>,
  align: "end",
  width: "w-36",
  phone,
});

const columns: Column<Count>[] = [
  {
    id: "surah",
    header: w("surah"),
    cell: (row) => w("name", { number: format.number(row().surah), name: row().name }),
    phone: "title",
  },
  figure("spoken", "side"),
  figure("text", "line"),
  figure("notes", "line"),
];

/** A newer text beside an older one of the same Edition (ADM-18). */
export default function ChangesPage() {
  const params = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const surahs = useSurahs();
  const set = createMemo(() => {
    const query = new URLSearchParams(location.search);
    const surah = Number(query.get("surah"));
    return {
      before: query.get("before") ?? undefined,
      surah: surah >= 1 && surah <= 114 ? surah : undefined,
      change: KINDS.find((one) => one === query.get("change")),
    };
  });
  const change = (id: string, value: string | undefined): void => {
    const query = new URLSearchParams(location.search);
    if (value) query.set(id, value);
    else query.delete(id);
    navigate(`${location.pathname}?${query.toString()}`, { replace: true });
  };
  const clear = (): void =>
    navigate(`${location.pathname}?before=${set().before ?? ""}`, { replace: true });
  const both = useApiQuery<TextComparison>(() => {
    const { id } = params;
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const { before } = set();
    return {
      queryKey: ["text-versions", id, "comparison", before],
      queryFn: async ({ signal }) => {
        const found = await compareTextVersions(id, { before: before ?? "" }, { signal });
        return {
          ...found,
          surahs: (found.surahs ?? []).map((one) => ({ ...one, id: String(one.surah) })),
        };
      },
      enabled: before !== undefined,
    };
  });
  const edition = useApiQuery<EditionView>(() => {
    const id = both.data?.after.edition_id;
    return {
      queryKey: ["editions", id],
      queryFn: ({ signal }) => getEdition(id ?? "", { signal }),
      enabled: id !== undefined,
    };
  });
  const list = useApiInfiniteQuery<Change>(() => {
    const { id } = params;
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const { before, surah, change: kind } = set();
    return {
      queryKey: ["text-versions", id, "changes", before, surah, kind],
      queryFn: async ({ signal, offset }) => {
        const page = await listTextChanges(
          id,
          { before: before ?? "", surah, change: kind, limit: 20, offset },
          { signal },
        );
        return {
          ...page,
          items: (page.items ?? []).map((one) => ({
            ...one,
            // The API sends null for a list with nothing in it, and its description does not say so.
            words: one.words ?? [],
            notes: one.notes ?? [],
            id: ayahText(one.surah, one.ayah_from, one.ayah_to),
          })),
        };
      },
      keepPrevious: true,
      enabled: before !== undefined,
    };
  });
  const nameOf = (surah: number): string =>
    surahs.data?.find(({ number }) => number === surah)?.name ?? "";
  const counts = createMemo((): Count[] | undefined =>
    both.data?.surahs.map((one) => ({ ...one, id: String(one.surah), name: nameOf(one.surah) })),
  );
  const isNothing = (): boolean =>
    both.data !== undefined && KINDS.every((kind) => both.data?.total[kind] === 0);
  return (
    <Page
      title={w("title")}
      heading={
        both.data &&
        w("heading", { after: both.data.after.version, before: both.data.before.version })
      }
      width="table"
      back={{ href: `/texts/${params.id}`, label: w("toText") }}
    >
      <Show when={set().before} fallback={<Note tone="info">{w("noBefore")}</Note>}>
        <Loaded query={both} codes={{ wrong_state: w("notMade") }}>
          {(data) => (
            <Show when={!isNothing()} fallback={<Note tone="success">{w("nothing")}</Note>}>
              <p class="max-w-prose text-ink-2">{w("intro")}</p>
              <Lists>
                <Section title={w("perSurah")}>
                  <DataTable
                    label={w("perSurah")}
                    columns={columns}
                    rows={counts()}
                    rowKey={(one) => one.id}
                    rowName={(one) => `${one.surah} ${one.name}`}
                    rowHref={(one) =>
                      `/texts/${params.id}/changes?before=${set().before}&surah=${one.surah}`
                    }
                    totals={{
                      label: w("totals"),
                      cells: Object.fromEntries(
                        KINDS.map((kind) => [kind, () => format.number(data().total[kind])]),
                      ),
                    }}
                  />
                </Section>
                <Section title={w("passages")}>
                  <FilterBar
                    label={w("find")}
                    filters={[
                      {
                        id: "change",
                        label: w("kind"),
                        any: w("anyKind"),
                        value: set().change,
                        options: KINDS.map((value) => ({ value, label: w(value) })),
                      },
                      {
                        id: "surah",
                        label: w("surah"),
                        any: w("anySurah"),
                        value: set().surah === undefined ? undefined : String(set().surah),
                        options: counts()?.map((one) => ({
                          value: one.id,
                          label: w("name", { number: format.number(one.surah), name: one.name }),
                        })),
                      },
                    ]}
                    onFilter={change}
                    onClear={clear}
                  />
                  <Show when={list.data} fallback={<SkeletonLines count={3} />}>
                    {(rows) => (
                      <>
                        <Show when={rows().length === 0}>
                          <EmptyState text={w("none")} />
                        </Show>
                        <For each={rows()} keyed={(one) => one.id}>
                          {(one) => (
                            <Passage change={one()} lang={edition.data?.language ?? "und"} />
                          )}
                        </For>
                      </>
                    )}
                  </Show>
                  <Show when={list.error}>
                    {(error) => (
                      <ErrorNotice
                        message={w("failed")}
                        error={error()}
                        onRetry={() => list.refetch()}
                      />
                    )}
                  </Show>
                  <Show when={list.hasMore}>
                    <div class="mt-4">
                      <Button busy={list.isLoadingMore} onClick={() => list.loadMore()}>
                        {w("more")}
                      </Button>
                    </div>
                  </Show>
                </Section>
              </Lists>
            </Show>
          )}
        </Loaded>
      </Show>
    </Page>
  );
}

/** The same letters, once put together and once in parts: both look alike. */
const isSameLook = (pieces: readonly TextPiece[]): boolean =>
  pieces.some((one, n) => {
    const next = pieces[n + 1];
    return (
      one.op === "removed" &&
      next?.op === "added" &&
      one.text !== next.text &&
      one.text.normalize("NFC") === next.text.normalize("NFC")
    );
  });

const ayahsOf = (segments: readonly SegmentView[]): string =>
  segments.map((one) => ayahText(one.surah, one.ayah_from, one.ayah_to)).join(", ");

function Passage(props: { change: Change; lang: string }): JSX.Element {
  return (
    <div class="mt-4 border-t border-line pt-4" data-change={props.change.id}>
      <AyahHead
        surah={props.change.surah}
        from={props.change.ayah_from}
        to={props.change.ayah_to}
      />
      <p class={props.change.change === "spoken" ? "font-semibold" : "text-ink-2"}>
        {w(`kinds.${props.change.change}`)}
      </p>
      <Show when={props.change.with_added_differs !== props.change.without_added_differs}>
        <p class="text-ink-2">
          {props.change.with_added_differs ? w("withAdded") : w("withoutAdded")}
        </p>
      </Show>
      <Show when={props.change.passages_differ}>
        <Note tone="attn" class="mt-2">
          <bdi>
            {w("joined", {
              before: ayahsOf(props.change.before),
              after: ayahsOf(props.change.after),
            })}
          </bdi>
        </Note>
      </Show>
      <Arabic surah={props.change.surah} from={props.change.ayah_from} to={props.change.ayah_to} />
      <Laid pieces={props.change.words} lang={props.lang} />
      <Show when={isSameLook(props.change.words) || isSameLook(props.change.notes)}>
        <Note tone="info" class="mt-2">
          {w("sameLooks")}
        </Note>
      </Show>
      {/* Between passages without notes the API still sends the line ends that divide them. */}
      <Show
        when={
          props.change.notes.some((one) => one.op !== "same") &&
          props.change.notes.some((one) => one.text.trim() !== "")
        }
      >
        <p class="mt-4 text-small text-ink-2">{w("notesTitle")}</p>
        <Laid pieces={props.change.notes} lang={props.lang} />
      </Show>
    </div>
  );
}

/** Both texts laid over each other. What went and what came is told by its line and by a word for a screen reader. */
function Laid(props: { pieces: readonly TextPiece[]; lang: string }): JSX.Element {
  const pieces = createMemo(() => props.pieces.map((one, n) => ({ ...one, id: String(n) })));
  return (
    <p {...written(props.lang)} data-laid="" class="meaning mt-2 whitespace-pre-wrap">
      <For each={pieces()} keyed={(one) => one.id}>
        {(piece) => (
          <Switch fallback={piece().text}>
            <Match when={piece().op === "removed"}>
              <del class="bg-danger-soft text-ink line-through decoration-2">
                <span data-tag="" lang="en" class="sr-only">
                  {w("onlyBefore")}
                </span>
                <Exact text={piece().text} hasBlanks={piece().text.trim() === ""} />
              </del>
            </Match>
            <Match when={piece().op === "added"}>
              <ins class="bg-brand-soft text-ink underline decoration-2 underline-offset-4">
                <span data-tag="" lang="en" class="sr-only">
                  {w("onlyAfter")}
                </span>
                <Exact text={piece().text} hasBlanks={piece().text.trim() === ""} />
              </ins>
            </Match>
          </Switch>
        )}
      </For>
    </p>
  );
}
