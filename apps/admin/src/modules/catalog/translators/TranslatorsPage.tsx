import {
  listLanguages,
  listTranslators,
  type LanguageView,
  type TranslatorView,
} from "@qp/api-client";
import { useApiInfiniteQuery, useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { Badge, Button } from "@qp/ui/foundation";
import { Plus } from "@qp/ui/icons";
import { showToast } from "@qp/ui/overlay";
import { useLocation, useNavigate } from "@solidjs/router";
import { Show, createMemo, createSignal } from "solid-js";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { languageName } from "~/lib/catalog/language-name";
import { t } from "~/lib/i18n";
import { LARGEST_PAGE, allOf } from "~/lib/pages";

import { TranslatorForm } from "./TranslatorForm";
import { words } from "./messages.en";

const w = createTranslator(words);

const columns: Column<TranslatorView>[] = [
  { id: "name", header: w("name"), cell: (row) => <bdi>{row().name}</bdi>, phone: "title" },
  {
    id: "language",
    header: w("language"),
    cell: (row) => languageName(row().language),
    width: "w-52",
    phone: "line",
  },
  {
    id: "state",
    header: w("state"),
    cell: (row) => <Badge>{row().is_disabled ? w("disabled") : w("active")}</Badge>,
    width: "w-36",
    phone: "side",
  },
];

/** Who translated, and into which language. */
export default function TranslatorsPage() {
  const may = useMay();
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = createSignal("");
  const [isAdding, setAdding] = createSignal(false);
  const set = createMemo(() => {
    const params = new URLSearchParams(location.search);
    const disabled = params.get("disabled");
    return {
      language: params.get("language") || undefined,
      disabled: disabled === "true" || disabled === "false" ? (disabled as "true") : undefined,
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

  const translators = useApiInfiniteQuery<TranslatorView>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const asked = { search: search() || undefined, ...set() };
    return {
      queryKey: ["translators", asked],
      queryFn: ({ signal, offset }) => listTranslators({ limit: 50, offset, ...asked }, { signal }),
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
      title={t("catalog.translators.title")}
      width="table"
      actions={
        may("translator:create")
          ? [{ label: w("add"), icon: Plus, onSelect: () => void setAdding(true) }]
          : []
      }
    >
      <Lists>
        <FilterBar
          label={w("find")}
          search={{ label: w("search"), value: search(), onSearch: (q) => setSearch(q.trim()) }}
          filters={[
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
            {
              id: "disabled",
              label: w("state"),
              any: w("anyState"),
              value: set().disabled,
              options: [
                { value: "false", label: w("active") },
                { value: "true", label: w("disabled") },
              ],
            },
          ]}
          onFilter={change}
          onClear={clear}
        />
        <DataTable
          label={t("catalog.translators.title")}
          columns={columns}
          rows={translators.data}
          query={translators}
          rowKey={(one) => one.id}
          rowName={(one) => `${one.name}, ${languageName(one.language)}`}
          rowHref={(one) => `/translators/${one.id}`}
          empty={
            <EmptyState
              text={w("empty")}
              action={
                <Show when={may("translator:create")}>
                  <Button onClick={() => setAdding(true)}>{w("add")}</Button>
                </Show>
              }
            />
          }
          onClearFilters={search() || set().language || set().disabled ? clear : undefined}
        />
      </Lists>
      <TranslatorForm
        open={isAdding()}
        onOpenChange={setAdding}
        onSaved={(translator) => {
          showToast(w("created"));
          navigate(`/translators/${translator.id}`);
        }}
      />
    </Page>
  );
}
