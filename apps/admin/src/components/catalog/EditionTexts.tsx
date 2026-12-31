import type { EditionView, TextVersionView } from "@qp/api-client";
import { DataTable, type Column } from "@qp/ui/data";
import { EmptyState } from "@qp/ui/feedback";
import { DateText, Section } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show, createMemo } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { Lists } from "~/components/Lists";
import { c } from "~/lib/catalog/text";
import { newestOf, useTextsOf, versionName, waitsFor } from "~/lib/catalog/texts";

import { Labelled } from "./Labelled";
import { TextState } from "./State";

/** The texts that an Edition has had, each from one file of its publisher (TRA-10). */
export function EditionTexts(props: { edition: EditionView; isFinal: boolean }): JSX.Element {
  const texts = useTextsOf(() => props.edition.id);
  const newest = createMemo(() => newestOf(texts.data ?? [])?.id);
  const columns: Column<TextVersionView>[] = [
    {
      id: "version",
      header: c("texts.versionLabel"),
      cell: (row) => <bdi>{versionName(row())}</bdi>,
      phone: "title",
    },
    {
      id: "state",
      header: c("state"),
      cell: (row) => (
        <>
          <TextState state={row().state} />
          <Show when={row().id === newest()}>
            <span class="block text-small text-ink-2">{c("texts.newest")}</span>
          </Show>
        </>
      ),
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
      cell: (row) => (
        <Labelled label={c("texts.released")}>
          <DateText value={row().released_at} zone="UTC" />
        </Labelled>
      ),
      width: "w-32",
      phone: "line",
    },
  ];
  return (
    <Section
      title={c("texts.title")}
      action={
        <Show when={!props.isFinal}>
          <AppLink href={`/editions/${props.edition.id}/texts/new`}>{c("texts.import")}</AppLink>
        </Show>
      }
    >
      <Lists>
        <DataTable
          label={c("texts.title")}
          columns={columns}
          rows={texts.data}
          query={texts}
          rowKey={(one) => one.id}
          rowName={versionName}
          rowHref={(one) => `/texts/${one.id}`}
          empty={<EmptyState text={c("texts.nothingYet")} />}
        />
      </Lists>
    </Section>
  );
}
