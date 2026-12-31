import {
  getSource,
  type EditionView,
  type PermissionRecordView,
  type SourceView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { NotFound, Note } from "@qp/ui/feedback";
import { Button } from "@qp/ui/foundation";
import { useLocation, useParams } from "@solidjs/router";
import { Show, createMemo } from "solid-js";

import { Loaded } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { useEditionsOf, useRecordsOf } from "~/lib/catalog/queries";
import { c } from "~/lib/catalog/text";
import { t } from "~/lib/i18n";

import { PermissionForm } from "./PermissionForm";
import { words } from "./messages.en";

const w = createTranslator(words);

/** Writing down what a publisher allows (SRC-4). /permissions/new?follows=… for one that follows another. */
export default function NewPermissionPage() {
  const params = useParams<{ id: string }>();
  const location = useLocation();
  const may = useMay();
  const asked = createMemo(() => {
    const query = new URLSearchParams(location.search);
    return { follows: query.get("follows"), edition: query.get("edition") };
  });
  const source = useApiQuery<SourceView>(() => {
    const { id } = params;
    return { queryKey: ["sources", id], queryFn: ({ signal }) => getSource(id, { signal }) };
  });
  const records = useRecordsOf(() => params.id);
  const mayName = (): boolean => may("translator:view");
  const editions = useEditionsOf(() => params.id, mayName);
  const home = (): string => `/sources/${params.id}`;

  /** All that the form is made of, together: a field that comes later would lose what was chosen. */
  const ground = {
    get data(): Ground | undefined {
      if (!source.data || !records.data || (mayName() && !editions.data)) return undefined;
      return { source: source.data, records: records.data, editions: editions.data };
    },
    get isPrevious() {
      return false;
    },
    get isPending() {
      return this.data === undefined && this.error === null;
    },
    get error() {
      return source.error ?? records.error ?? editions.error;
    },
    refetch() {
      for (const one of [source, records, editions]) one.refetch();
    },
  };
  return (
    <Page
      title={w("newPermission")}
      back={{ href: home(), label: source.data?.name ?? w("source") }}
    >
      <Loaded query={ground} back={<Button href="/sources">{w("back")}</Button>}>
        {(all) => {
          const followed = (): PermissionRecordView | undefined =>
            all().records.find((one) => one.id === asked().follows);
          return (
            <Show
              when={all().source.purge_asked_at === null}
              fallback={<Note tone="attn">{c("sourceDeleted")}</Note>}
            >
              <Show
                when={asked().follows === null || followed()}
                fallback={
                  <NotFound
                    text={t("states.notFound")}
                    action={<Button href={home()}>{w("source")}</Button>}
                  />
                }
              >
                <Show
                  when={!followed()?.followed_by_id}
                  fallback={<Note tone="attn">{w("followedAlready")}</Note>}
                >
                  <PermissionForm
                    source={all().source}
                    editions={all().editions}
                    edition={asked().edition}
                    follows={followed()}
                    followsId={asked().follows ?? ""}
                    records={all().records}
                    home={home()}
                  />
                </Show>
              </Show>
            </Show>
          );
        }}
      </Loaded>
    </Page>
  );
}

interface Ground {
  source: SourceView;
  records: PermissionRecordView[];
  editions: EditionView[] | undefined;
}
