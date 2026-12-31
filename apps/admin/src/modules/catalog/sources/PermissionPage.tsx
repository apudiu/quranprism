import {
  getSource,
  withdrawPermissionRecord,
  type PermissionRecordView,
  type SourceView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { NotFound, Note } from "@qp/ui/feedback";
import { ReasonDialog } from "@qp/ui/form/inputs";
import {
  Badge,
  Button,
  DateText,
  Definition,
  DefinitionList,
  Section,
  formatBytes,
  type PageAction,
} from "@qp/ui/foundation";
import { FileText } from "@qp/ui/icons";
import { showToast } from "@qp/ui/overlay";
import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createMemo, createSignal } from "solid-js";

import { Loaded } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { DocumentButton } from "~/components/catalog/DocumentButton";
import { PermissionState } from "~/components/catalog/State";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { barrierOf, lastDayOf, permissionStanding } from "~/lib/catalog/allowed";
import { ENDS_SOON, useEditionsOf, useRecordsOf } from "~/lib/catalog/queries";
import { c, daysText, endsText } from "~/lib/catalog/text";
import { LOCALE, t } from "~/lib/i18n";

import { Terms } from "./Terms";
import { words } from "./messages.en";

const w = createTranslator(words);

/** One permission as it was written down. It is never changed: it ends, is withdrawn, or another one follows it (S68). */
export default function PermissionPage() {
  const params = useParams<{ id: string; permissionId: string }>();
  const may = useMay();
  const [isAsking, setAsking] = createSignal(false);
  const home = (): string => `/sources/${params.id}`;
  const source = useApiQuery<SourceView>(() => {
    const { id } = params;
    return { queryKey: ["sources", id], queryFn: ({ signal }) => getSource(id, { signal }) };
  });
  // All of them: when it ends is said by the one that follows it.
  const records = useRecordsOf(() => params.id);
  const record = createMemo(() => records.data?.find((one) => one.id === params.permissionId));
  const editions = useEditionsOf(
    () => params.id,
    () => may("translator:view"),
  );
  const names = createMemo(
    () => editions.data && new Map(editions.data.map((one) => [one.id, one.title])),
  );
  const withdraw = useApiMutation<{ id: string; reason: string }, PermissionRecordView>({
    mutationFn: ({ id, reason }) => withdrawPermissionRecord(id, { reason }),
    permission: "source:update",
    onSuccess: () => showToast(w("withdrawPermissionDone")),
  });
  const isFinal = (): boolean => source.data !== undefined && source.data.purge_asked_at !== null;

  const actions = (): PageAction[] => {
    const one = record();
    if (!one || !source.data) return [];
    const mayChange = may("source:update") && !isFinal();
    return [
      // Only one can follow it, and nobody follows what was withdrawn: a new one says it anew.
      ...(mayChange && one.followed_by_id === null && one.status !== "withdrawn"
        ? [{ label: w("followThis"), href: `${home()}/permissions/new?follows=${one.id}` }]
        : []),
      ...(may("audit_log:view")
        ? [
            {
              label: c("history"),
              icon: FileText,
              href: `/audit-log?permission=${one.id}`,
              inMenu: true,
            },
          ]
        : []),
      ...(mayChange && one.withdrawn_at === null
        ? [
            {
              label: w("withdrawPermission"),
              variant: "danger" as const,
              onSelect: () => void setAsking(true),
              inMenu: true,
            },
          ]
        : []),
    ];
  };

  return (
    <Page
      title={w("permission")}
      heading={source.data && record() ? w("permissionOf", { name: source.data.name }) : undefined}
      meta={
        <Show when={source.data && record()}>
          {(one) => (
            <span class="flex flex-wrap items-center gap-2">
              <PermissionState standing={permissionStanding(one(), source.data)} />
              <Show when={endsSoon(one())}>{(text) => <Badge tone="attn">{text()}</Badge>}</Show>
            </span>
          )}
        </Show>
      }
      back={{ href: home(), label: source.data?.name ?? w("source") }}
      actions={actions()}
    >
      <Loaded query={source} back={<Button href="/sources">{w("back")}</Button>}>
        {(from) => (
          <Loaded query={records}>
            {(all) => (
              <Show
                when={record()}
                fallback={
                  <NotFound
                    text={t("states.notFound")}
                    action={<Button href={home()}>{w("source")}</Button>}
                  />
                }
              >
                {(one) => (
                  <>
                    <Show when={one().status === "in_force" && barrierOf(from())}>
                      {(why) => (
                        <Note tone="attn" class="mb-6">
                          {c(`nothing.${why()}`)}
                        </Note>
                      )}
                    </Show>
                    <Show when={one().withdrawn_at}>
                      <Withdrawn record={one()} />
                    </Show>
                    <Terms
                      terms={{ ...one(), valid_until: lastDayOf(one(), all()) }}
                      names={names()}
                      document={<Letter record={one()} />}
                    />
                    <p class="mt-3 max-w-prose text-small text-ink-2">{w("lasts")}</p>
                    <Chain record={one()} all={all()} home={home()} />
                    <ReasonDialog
                      open={isAsking()}
                      onOpenChange={setAsking}
                      record={one()}
                      title={w("withdrawPermissionTitle")}
                      text={w("withdrawPermissionText")}
                      action={w("withdrawPermission")}
                      danger
                      hint={w("whyHint")}
                      save={withdraw}
                      codes={{
                        permission_withdrawn: w("withdrawnAlready"),
                        source_purged: c("sourceDeleted"),
                      }}
                      onReason={(reason, { id }) => withdraw.mutate({ id, reason })}
                    />
                  </>
                )}
              </Show>
            )}
          </Loaded>
        )}
      </Loaded>
    </Page>
  );
}

const endsSoon = ({ days_left }: PermissionRecordView): string | undefined =>
  days_left !== null && days_left <= ENDS_SOON ? endsText(days_left) : undefined;

function Withdrawn(props: { record: PermissionRecordView }): JSX.Element {
  return (
    <div class="mb-6">
      <p class="text-small font-medium text-ink-2">{w("withdrawnBecause")}</p>
      <p dir="auto" class="whitespace-pre-line">
        {props.record.withdrawn_reason}
      </p>
      <p class="text-small text-ink-2">
        <DateText value={props.record.withdrawn_at} />
        <Show when={props.record.withdrawn_by_name}>
          {(name) => <> {w("decidedBy", { name: name() })}</>}
        </Show>
      </p>
    </div>
  );
}

function Letter(props: { record: PermissionRecordView }): JSX.Element {
  const may = useMay();
  return (
    <>
      <p>
        <bdi>{props.record.document_name}</bdi>{" "}
        <span class="figures text-small text-ink-2">
          {formatBytes(props.record.document_bytes, LOCALE)}
        </span>
      </p>
      <div class="mt-2">
        <DocumentButton record={props.record.id} />
      </div>
      <Show when={!may("source:update")}>
        <p class="text-small text-ink-2">{w("documentNoRight")}</p>
      </Show>
    </>
  );
}

/** Which one it follows and which follows it, and who wrote it down. */
function Chain(props: {
  record: PermissionRecordView;
  all: readonly PermissionRecordView[];
  home: string;
}): JSX.Element {
  const link = (id: string | null): JSX.Element => (
    <Show when={props.all.find((one) => one.id === id)}>
      {(other) => (
        <a
          href={`${props.home}/permissions/${other().id}`}
          class="touch-target font-semibold text-brand underline-offset-2 hover:underline"
        >
          {daysText(other().valid_from, lastDayOf(other(), props.all))}
        </a>
      )}
    </Show>
  );
  return (
    <Section title={w("chain")}>
      <DefinitionList>
        <Show when={props.record.follows_id}>
          {(id) => <Definition label={w("chainBefore")}>{link(id())}</Definition>}
        </Show>
        <Show when={props.record.followed_by_id}>
          {(id) => <Definition label={w("chainAfter")}>{link(id())}</Definition>}
        </Show>
        <Definition label={w("writtenBy")}>
          <DateText value={props.record.created_at} />
          <Show when={props.record.created_by_name}>
            {(name) => <> {w("decidedBy", { name: name() })}</>}
          </Show>
        </Definition>
      </DefinitionList>
    </Section>
  );
}
