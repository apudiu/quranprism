import { listTextVersions, type TextVersionView } from "@qp/api-client";
import { useApiInfiniteQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { DataTable, FilterBar, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { DateText } from "@qp/ui/foundation";
import { useLocation, useNavigate } from "@solidjs/router";
import { createMemo } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { Lists } from "~/components/Lists";
import { Page } from "~/components/Page";
import { TextState } from "~/components/catalog/State";
import { c } from "~/lib/catalog/text";
import { TEXT_STATES, versionName, waitsFor } from "~/lib/catalog/texts";
import { t } from "~/lib/i18n";

import { words } from "./messages.en";

const w = createTranslator(words);

const columns: Column<TextVersionView>[] = [
  {
    id: "text",
    header: w("edition"),
    cell: (row) => (
      <>
        <bdi>{row().edition_slug}</bdi>
        <span class="block text-small text-ink-2">
          <bdi>{versionName(row())}</bdi>
        </span>
      </>
    ),
    phone: "title",
  },
  {
    id: "state",
    header: c("state"),
    cell: (row) => <TextState state={row().state} />,
    width: "w-36",
    phone: "side",
  },
  {
    id: "waits",
    header: c("texts.waits"),
    cell: (row) => waitsFor(row()),
    width: "w-60",
    phone: "line",
  },
  {
    id: "released",
    header: c("texts.released"),
    cell: (row) => <DateText value={row().released_at} zone="UTC" />,
    width: "w-32",
    phone: "hidden",
  },
];

/** All texts, and what each of them waits for. */
export default function TextsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const set = createMemo(() => {
    const params = new URLSearchParams(location.search);
    return {
      state: TEXT_STATES.find((state) => state === params.get("state")),
      edition_id: params.get("edition") || undefined,
    };
  });
  const change = (id: string, value: string | undefined): void => {
    const params = new URLSearchParams(location.search);
    if (value) params.set(id, value);
    else params.delete(id);
    navigate(`${location.pathname}?${params.toString()}`, { replace: true });
  };
  const texts = useApiInfiniteQuery<TextVersionView>(() => {
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const asked = { ...set() };
    return {
      queryKey: ["text-versions", "list", asked],
      queryFn: ({ signal, offset }) =>
        listTextVersions({ limit: 50, offset, ...asked }, { signal }),
      keepPrevious: true,
    };
  });
  return (
    <Page title={t("catalog.texts.title")} width="table">
      <Lists>
        <FilterBar
          label={w("find")}
          filters={[
            {
              id: "state",
              label: c("state"),
              any: w("anyState"),
              value: set().state,
              options: TEXT_STATES.map((value) => ({ value, label: c(`texts.states.${value}`) })),
            },
            {
              id: "edition",
              label: w("edition"),
              value: set().edition_id,
              valueLabel: texts.data?.[0]?.edition_slug ?? w("oneEdition"),
            },
          ]}
          onFilter={change}
          onClear={() => navigate(location.pathname, { replace: true })}
        />
        <DataTable
          label={t("catalog.texts.title")}
          columns={columns}
          rows={texts.data}
          query={texts}
          rowKey={(one) => one.id}
          rowName={(one) => `${one.edition_slug}, ${versionName(one)}`}
          rowHref={(one) => `/texts/${one.id}`}
          empty={
            <EmptyState
              text={w("empty")}
              action={
                <AppLink href="/editions" button="secondary">
                  {w("toEditions")}
                </AppLink>
              }
            />
          }
          onClearFilters={
            set().state || set().edition_id
              ? () => navigate(location.pathname, { replace: true })
              : undefined
          }
        />
      </Lists>
    </Page>
  );
}
