import { getSource, type SourceView } from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { EmptyState, Note } from "@qp/ui/feedback";
import {
  Button,
  DateText,
  Definition,
  DefinitionList,
  Section,
  type PageAction,
} from "@qp/ui/foundation";
import { FileText, Pencil, Trash2 } from "@qp/ui/icons";
import { showToast } from "@qp/ui/overlay";
import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show, createSignal } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { Loaded, isGone } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { Allowed } from "~/components/catalog/Allowed";
import { Blocks } from "~/components/catalog/Blocks";
import { EditionList } from "~/components/catalog/EditionList";
import { SourceState } from "~/components/catalog/State";
import { useMay } from "~/lib/account";
import { useBlocks, useRecordsOf } from "~/lib/catalog/queries";
import { c } from "~/lib/catalog/text";

import { Decide, type Decision } from "./Decide";
import { History } from "./History";
import { SourceForm } from "./SourceForm";
import { words } from "./messages.en";

const w = createTranslator(words);
const LIST = "/sources";

/** One Source: what of it may be used today, what it ever told us, and what was decided (ADM-16). */
export default function SourcePage() {
  const params = useParams<{ id: string }>();
  const may = useMay();
  const [open, setOpen] = createSignal<"edit" | Decision>();
  const source = useApiQuery<SourceView>(() => {
    const { id } = params;
    return { queryKey: ["sources", id], queryFn: ({ signal }) => getSource(id, { signal }) };
  });
  const records = useRecordsOf(() => params.id);
  const blocks = useBlocks();
  const isFinal = (): boolean => source.data !== undefined && source.data.purge_asked_at !== null;

  const actions = (): PageAction[] => {
    const { data } = source;
    if (!data || isGone(source.error)) return [];
    const mayDecide = may("source:update") && !isFinal();
    const state = data.state;
    return [
      ...(mayDecide && state !== "approved"
        ? [{ label: w("approve"), onSelect: () => void setOpen("approve") }]
        : []),
      ...(mayDecide && state === "approved"
        ? [{ label: w("addPermission"), href: `${LIST}/${data.id}/permissions/new` }]
        : []),
      ...(mayDecide && state === "proposed"
        ? [{ label: w("refuse"), onSelect: () => void setOpen("refuse") }]
        : []),
      ...(mayDecide
        ? [
            {
              label: w("edit"),
              icon: Pencil,
              variant: "secondary" as const,
              onSelect: () => void setOpen("edit"),
            },
          ]
        : []),
      ...(may("audit_log:view")
        ? [
            {
              label: c("history"),
              icon: FileText,
              href: `/audit-log?source=${data.id}`,
              inMenu: true,
            },
          ]
        : []),
      ...(mayDecide && (state === "proposed" || state === "approved")
        ? [
            {
              label: w("withdraw"),
              variant: "danger" as const,
              onSelect: () => void setOpen("withdraw"),
              inMenu: true,
            },
          ]
        : []),
      // Its page says first what goes and what stays, and that it has to be withdrawn before.
      ...(may("source:purge")
        ? [
            {
              label: isFinal() ? w("purgeShow") : w("purge"),
              icon: Trash2,
              href: `${LIST}/${data.id}/delete`,
              inMenu: true,
            },
          ]
        : []),
    ];
  };

  return (
    <Page
      title={w("source")}
      heading={isGone(source.error) ? undefined : source.data?.name}
      meta={
        <Show when={!isGone(source.error) && source.data}>
          {(data) => <SourceState source={data()} />}
        </Show>
      }
      back={{ href: LIST, label: w("back") }}
      actions={actions()}
    >
      <Loaded query={source} back={<Button href={LIST}>{w("back")}</Button>}>
        {(data) => (
          <>
            <Section title={w("today")}>
              <Loaded query={records}>
                {(all) => (
                  <Loaded query={blocks}>
                    {(blocked) => <Allowed source={data()} records={all()} blocks={blocked()} />}
                  </Loaded>
                )}
              </Loaded>
            </Section>
            <Section
              title={w("permissions")}
              action={
                <Show when={!isFinal() && (records.data?.length ?? 0) > 0}>
                  <AppLink href={`${LIST}/${data().id}/permissions/new`}>
                    {w("addPermission")}
                  </AppLink>
                </Show>
              }
            >
              <Loaded query={records}>
                {(all) => (
                  <Show
                    when={all().length > 0}
                    fallback={
                      <EmptyState
                        text={w("noPermissions")}
                        action={
                          <Show when={may("source:update") && !isFinal()}>
                            <Button href={`${LIST}/${data().id}/permissions/new`}>
                              {w("addPermission")}
                            </Button>
                          </Show>
                        }
                      />
                    }
                  >
                    <History source={data()} records={all()} />
                  </Show>
                )}
              </Loaded>
            </Section>
            <EditionList of="source" id={data().id} isFinal={isFinal()} />
            <Blocks kind="source" id={data().id} isFinal={isFinal()} />
            <Section title={w("about")}>
              <About source={data()} />
            </Section>
            <Section title={w("decision")}>
              <Decided source={data()} />
            </Section>
            <SourceForm
              open={open() === "edit"}
              onOpenChange={(is) => setOpen(is ? "edit" : undefined)}
              source={data()}
              onSaved={() => showToast(w("saved"))}
            />
            <Decide
              source={data()}
              records={records}
              open={decisionIn(open())}
              onClose={() => setOpen(undefined)}
            />
          </>
        )}
      </Loaded>
    </Page>
  );
}

const decisionIn = (open: "edit" | Decision | undefined): Decision | undefined =>
  open === "edit" ? undefined : open;

function About(props: { source: SourceView }): JSX.Element {
  return (
    <DefinitionList>
      <Definition label={w("kind")}>{c(`kinds.${props.source.kind}`)}</Definition>
      <Definition label={w("url")}>
        <a
          href={props.source.url}
          target="_blank"
          rel="noopener noreferrer"
          class="touch-target font-semibold text-brand underline-offset-2 hover:underline"
        >
          <bdi>{props.source.url}</bdi>
        </a>
      </Definition>
      <Definition label={w("slug")}>{props.source.slug}</Definition>
      <Definition label={w("description")}>
        <Show
          when={props.source.description}
          fallback={<span class="text-ink-2">{w("noDescription")}</span>}
        >
          <span dir="auto" class="block whitespace-pre-line">
            {props.source.description}
          </span>
        </Show>
      </Definition>
      <Definition label={w("addedOn")}>
        <DateText value={props.source.created_at} />
      </Definition>
    </DefinitionList>
  );
}

/** Who decided, when and why. The earlier decisions are in the log. */
function Decided(props: { source: SourceView }): JSX.Element {
  return (
    <Show when={props.source.decided_at} fallback={<Note tone="info">{w("undecided")}</Note>}>
      <p>
        {w("decided", {
          state: c(`sourceStates.${props.source.state}`),
        })}
      </p>
      <p dir="auto" class="mt-1 whitespace-pre-line">
        {props.source.reason}
      </p>
      <p class="mt-1 text-small text-ink-2">
        <DateText value={props.source.decided_at} />
        <Show when={props.source.decided_by_name}>
          {(name) => <> {w("decidedBy", { name: name() })}</>}
        </Show>
      </p>
      <Show when={props.source.state === "approved" && props.source.criteria_met.length > 0}>
        <h3 class="mt-4 text-small font-medium text-ink-2">{w("checked")}</h3>
        <ul class="mt-1 list-disc ps-5">
          <For each={props.source.criteria_met}>{(name) => <li>{criterion(name)}</li>}</For>
        </ul>
      </Show>
    </Show>
  );
}

/** One that a later version of the API asks is shown as it is called there. */
const criterion = (name: string): string =>
  Object.hasOwn(words.criteria, name) ? words.criteria[name as keyof typeof words.criteria] : name;
