import { listEditions, type EditionView } from "@qp/api-client";
import { useApiInfiniteQuery } from "@qp/app/api-query";
import { DataTable, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { Section } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show, untrack } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { Lists } from "~/components/Lists";
import { useMay } from "~/lib/account";
import { languageName } from "~/lib/catalog/language-name";
import { c } from "~/lib/catalog/text";

import { EditionState } from "./State";

const title: Column<EditionView> = {
  id: "title",
  header: c("title"),
  cell: (row) => <bdi>{row().title}</bdi>,
  phone: "title",
};
const rest: Column<EditionView>[] = [
  {
    id: "language",
    header: c("language"),
    cell: (row) => languageName(row().language),
    width: "w-36",
    phone: "line",
  },
  {
    id: "state",
    header: c("state"),
    cell: (row) => <EditionState state={row().state} />,
    width: "w-36",
    phone: "side",
  },
];
const ofSource: Column<EditionView>[] = [
  title,
  {
    id: "translator",
    header: c("translator"),
    cell: (row) => <bdi>{row().translator_name}</bdi>,
    width: "w-52",
    phone: "line",
  },
  ...rest,
];
const ofTranslator: Column<EditionView>[] = [
  title,
  {
    id: "source",
    header: c("source"),
    cell: (row) => <bdi>{row().source_name}</bdi>,
    width: "w-52",
    phone: "line",
  },
  ...rest,
];

/** The Editions of a Source, or of a Translator. Not there for who may not see any. */
export function EditionList(props: {
  of: "source" | "translator";
  id: string;
  /** Nothing can be added to it. */
  isFinal?: boolean;
}): JSX.Element {
  const may = useMay();
  return (
    <Show when={may("translator:view")}>
      <Table {...props} />
    </Show>
  );
}

function Table(props: { of: "source" | "translator"; id: string; isFinal?: boolean }): JSX.Element {
  // A page is about the one or the other.
  const of = untrack(() => props.of);
  const editions = useApiInfiniteQuery<EditionView>(() => {
    const asked = { [`${of}_id`]: props.id };
    return {
      queryKey: ["editions", asked],
      queryFn: ({ signal, offset }) => listEditions({ limit: 50, offset, ...asked }, { signal }),
    };
  });
  const add = (): JSX.Element => (
    <Show when={!props.isFinal}>
      <AppLink href={`/editions/new?${of}=${props.id}`}>{c("newEdition")}</AppLink>
    </Show>
  );
  return (
    <Section title={c("editions")} action={add()}>
      <Lists>
        <DataTable
          label={c("editions")}
          columns={of === "source" ? ofSource : ofTranslator}
          rows={editions.data}
          query={editions}
          rowKey={(edition) => edition.id}
          rowName={(edition) => edition.title}
          rowHref={(edition) => `/editions/${edition.id}`}
          empty={
            <EmptyState
              text={of === "source" ? c("noEditionsOfSource") : c("noEditionsOfTranslator")}
            />
          }
        />
      </Lists>
    </Section>
  );
}
