import { listEditions, listLanguages, type EditionView, type LanguageView } from "@qp/api-client";
import { useApiInfiniteQuery, useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { Button } from "@qp/ui/foundation";
import { Plus } from "@qp/ui/icons";
import { useLocation, useNavigate } from "@solidjs/router";
import { Show, createMemo, createSignal } from "solid-js";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { EditionState } from "~/components/catalog/State";
import { useMay } from "~/lib/account";
import { languageName } from "~/lib/catalog/language-name";
import { c } from "~/lib/catalog/text";
import { t } from "~/lib/i18n";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { words } from "./messages.en";

const w = createTranslator(words);
const NEW = "/editions/new";
const STATES = ["draft", "demo", "published", "disabled"] as const;

const columns: Column<EditionView>[] = [
  { id: "title", header: w("title"), cell: (row) => <bdi>{row().title}</bdi>, phone: "title" },
  {
    id: "translator",
    header: w("translator"),
    cell: (row) => <bdi>{row().translator_name}</bdi>,
    width: "w-52",
    phone: "line",
  },
  {
    id: "language",
    header: w("language"),
    cell: (row) => languageName(row().language),
    width: "w-36",
    phone: "line",
  },
  {
    id: "source",
    header: w("source"),
    cell: (row) => <bdi>{row().source_name}</bdi>,
    width: "w-52",
    phone: "hidden",
  },
  {
    id: "state",
    header: w("state"),
    cell: (row) => <EditionState state={row().state} />,
    width: "w-36",
    phone: "side",
  },
];

/** The translations as they were published. */
export default function EditionsPage() {
  const may = useMay();
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = createSignal("");
  const set = createMemo(() => {
    const params = new URLSearchParams(location.search);
    return {
      state: STATES.find((state) => state === params.get("state")),
      language: params.get("language") || undefined,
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
  const editions = useApiInfiniteQuery<EditionView>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const asked = { search: search() || undefined, ...set() };
    return {
      queryKey: ["editions", asked],
      queryFn: ({ signal, offset }) => listEditions({ limit: 50, offset, ...asked }, { signal }),
      keepPrevious: true,
    };
  });
  const languages = useApiQuery<LanguageView[]>(() => ({
    queryKey: ["languages", "all"],
    queryFn: ({ signal }) =>
      allOf((offset) => listLanguages({ limit: LARGEST_PAGE, offset }, { signal })),
    enabled: may("language:view"),
  }));
  return (
    <Page
      title={t("catalog.editions.title")}
      width="table"
      actions={may("translator:create") ? [{ label: w("add"), icon: Plus, href: NEW }] : []}
    >
      <Lists>
        <FilterBar
          label={w("find")}
          search={{ label: w("search"), value: search(), onSearch: (q) => setSearch(q.trim()) }}
          filters={[
            {
              id: "state",
              label: w("state"),
              any: w("anyState"),
              value: set().state,
              options: STATES.map((value) => ({ value, label: c(`editionStates.${value}`) })),
            },
            {
              id: "language",
              label: w("language"),
              any: w("anyLanguage"),
              value: set().language,
              valueLabel: languageName(set().language ?? ""),
              options: languages.data
                ?.filter((one) => one.tag !== "ar")
                .map((one) => ({ value: one.tag, label: one.name_english })),
            },
          ]}
          onFilter={change}
          onClear={clear}
        />
        <DataTable
          label={t("catalog.editions.title")}
          columns={columns}
          rows={editions.data}
          query={editions}
          rowKey={(one) => one.id}
          rowName={(one) => `${one.title}, ${one.translator_name}`}
          rowHref={(one) => `/editions/${one.id}`}
          empty={
            <EmptyState
              text={w("empty")}
              action={
                <Show when={may("translator:create")}>
                  <Button href={NEW}>{w("add")}</Button>
                </Show>
              }
            />
          }
          onClearFilters={search() || set().state || set().language ? clear : undefined}
        />
      </Lists>
    </Page>
  );
}
