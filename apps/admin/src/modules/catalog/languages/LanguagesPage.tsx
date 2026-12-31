import { disableLanguage, enableLanguage, listLanguages, type LanguageView } from "@qp/api-client";
import { useApiInfiniteQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { useRow } from "@qp/ui/form";
import { Badge, Button } from "@qp/ui/foundation";
import { FileText, Pencil, Plus } from "@qp/ui/icons";
import { Confirm, showToast, type MenuItem } from "@qp/ui/overlay";
import { useLocation, useNavigate } from "@solidjs/router";
import { Show, createMemo, createSignal } from "solid-js";

import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { c } from "~/lib/catalog/text";
import { t } from "~/lib/i18n";

import { LanguageForm } from "./LanguageForm";
import { words } from "./messages.en";

const w = createTranslator(words);

/** The one that is translated. The API keeps it as it is. */
const isArabic = (language: LanguageView): boolean => language.tag === "ar";

const columns: Column<LanguageView>[] = [
  { id: "english", header: w("nameEnglish"), cell: (row) => row().name_english, phone: "title" },
  {
    id: "native",
    header: w("nameNative"),
    cell: (row) => (
      <span lang={row().tag} dir={row().direction}>
        {row().name_native}
      </span>
    ),
    width: "w-64",
    phone: "line",
  },
  {
    id: "tag",
    header: w("tag"),
    cell: (row) => <bdi>{row().tag}</bdi>,
    width: "w-36",
    phone: "side",
  },
  {
    id: "state",
    header: w("state"),
    cell: (row) => (
      <>
        <Badge>{row().is_disabled ? w("disabled") : w("active")}</Badge>
        <Show when={isArabic(row())}>
          <span class="block text-small text-ink-2">{w("arabicFixed")}</span>
        </Show>
      </>
    ),
    width: "w-64",
    phone: "line",
  },
];

/** What a listener can choose from (ADM-2). */
export default function LanguagesPage() {
  const may = useMay();
  const location = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = createSignal("");
  const [form, setForm] = createSignal<"new" | "edit">();
  const [chosen, setChosen] = createSignal<string>();
  const [isAsking, setAsking] = createSignal(false);

  /** The address of a language in links from other pages: /languages?disabled=true. */
  const disabled = createMemo((): "true" | "false" | undefined => {
    const value = new URLSearchParams(location.search).get("disabled");
    return value === "true" || value === "false" ? value : undefined;
  });
  const filter = (value: string | undefined): void =>
    navigate(value ? `${location.pathname}?disabled=${value}` : location.pathname, {
      replace: true,
    });
  const clear = (): void => {
    setSearch("");
    filter(undefined);
  };

  const languages = useApiInfiniteQuery<LanguageView>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const asked = { search: search() || undefined, disabled: disabled() };
    return {
      queryKey: ["languages", asked],
      queryFn: ({ signal, offset }) => listLanguages({ limit: 50, offset, ...asked }, { signal }),
      keepPrevious: true,
    };
  });
  const row = useRow(chosen, () => languages.data);
  const turn = useApiMutation<LanguageView, LanguageView>({
    mutationFn: ({ id, is_disabled }) => (is_disabled ? enableLanguage(id) : disableLanguage(id)),
    record: row,
    permission: "language:disable",
    onSuccess: (language) => showToast(language.is_disabled ? w("disableDone") : w("enableDone")),
  });

  const actions = (language: LanguageView): MenuItem[] => {
    const { id, is_disabled } = language;
    return [
      ...(may("language:update")
        ? [
            {
              label: w("edit"),
              icon: Pencil,
              onSelect: () => {
                setChosen(id);
                setForm("edit");
              },
            },
          ]
        : []),
      ...(may("audit_log:view")
        ? [{ label: c("history"), icon: FileText, href: `/audit-log?language=${id}` }]
        : []),
      ...(may("language:disable") && !isArabic(language)
        ? [
            {
              label: is_disabled ? w("enable") : w("disable"),
              danger: !is_disabled,
              onSelect: () => {
                setChosen(id);
                setAsking(true);
              },
            },
          ]
        : []),
    ];
  };

  return (
    <Page
      title={t("catalog.languages.title")}
      width="table"
      actions={
        may("language:create")
          ? [{ label: w("add"), icon: Plus, onSelect: () => void setForm("new") }]
          : []
      }
    >
      <Lists>
        <FilterBar
          label={w("find")}
          search={{ label: w("search"), value: search(), onSearch: (q) => setSearch(q.trim()) }}
          filters={[
            {
              id: "disabled",
              label: w("state"),
              any: w("anyState"),
              value: disabled(),
              options: [
                { value: "false", label: w("active") },
                { value: "true", label: w("disabled") },
              ],
            },
          ]}
          onFilter={(_, value) => filter(value)}
          onClear={clear}
        />
        <DataTable
          label={t("catalog.languages.title")}
          columns={columns}
          rows={languages.data}
          query={languages}
          rowKey={(one) => one.id}
          rowName={(one) => `${one.name_english}, ${one.tag}`}
          rowActions={actions}
          empty={
            <EmptyState
              text={w("empty")}
              action={
                <Show when={may("language:create")}>
                  <Button onClick={() => setForm("new")}>{w("add")}</Button>
                </Show>
              }
            />
          }
          onClearFilters={search() || disabled() ? clear : undefined}
        />
      </Lists>
      <LanguageForm
        isNew
        open={form() === "new"}
        onOpenChange={(is) => setForm(is ? "new" : undefined)}
      />
      <LanguageForm
        isNew={false}
        language={row()}
        open={form() === "edit"}
        onOpenChange={(is) => setForm(is ? "edit" : undefined)}
      />
      <Confirm
        open={isAsking()}
        onOpenChange={setAsking}
        title={
          row()?.is_disabled
            ? w("enableTitle", { name: row()?.name_english ?? "" })
            : w("disableTitle", { name: row()?.name_english ?? "" })
        }
        text={row()?.is_disabled ? w("enableText") : w("disableText")}
        action={row()?.is_disabled ? w("enable") : w("disable")}
        danger={row()?.is_disabled === false}
        save={turn}
        onConfirm={() => {
          const language = row();
          return language ? turn.mutate({ ...language }) : false;
        }}
      />
    </Page>
  );
}
