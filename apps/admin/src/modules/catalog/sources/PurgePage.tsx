import {
  getSource,
  purgeSource,
  showSourcePurge,
  type PurgedTable,
  type SourceView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Note } from "@qp/ui/feedback";
import {
  Button,
  DateText,
  Definition,
  DefinitionList,
  Section,
  TimeText,
  formatBytes,
} from "@qp/ui/foundation";
import { Confirm, showToast } from "@qp/ui/overlay";
import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show, createSignal, onCleanup, untrack } from "solid-js";

import { Loaded, isGone } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useApiMutation } from "~/lib/api-mutation";
import { standingOf } from "~/lib/catalog/allowed";
import { LOCALE, format } from "~/lib/i18n";

import { words } from "./messages.en";

const w = createTranslator(words);
const ASK_AGAIN_MS = 5000;
/** Deleting files takes seconds. After this long nobody knows whether it still goes on. */
const HANGS_AFTER_MS = 2 * 60_000;

const codes = { slug_mismatch: w("slugMismatch"), wrong_state: w("purgeFirst") };

interface Preview {
  id: string;
  tables: (PurgedTable & { id: string })[];
  files: number;
  bytes: number;
}

/** Deleting what a publisher wants to have deleted (SRC-19): what goes, what stays, and how far it is (S66). */
export default function PurgePage() {
  const params = useParams<{ id: string }>();
  const home = (): string => `/sources/${params.id}`;
  const source = useApiQuery<SourceView>(() => {
    const { id } = params;
    return {
      queryKey: ["sources", id],
      queryFn: ({ signal }) => getSource(id, { signal }),
      pollEvery: (data) => (data && standingOf(data) === "purging" ? ASK_AGAIN_MS : undefined),
    };
  });
  return (
    <Page
      title={w("purgeTitle")}
      heading={
        source.data && !isGone(source.error)
          ? w("purgeHeading", { name: source.data.name })
          : undefined
      }
      back={{ href: home(), label: source.data?.name ?? w("source") }}
    >
      <Loaded query={source} back={<Button href="/sources">{w("back")}</Button>}>
        {(data) => (
          <Show when={data().purge_asked_at === null} fallback={<Asked source={data()} />}>
            <p class="max-w-prose">{w("purgeWhen")}</p>
            <Show
              when={data().state === "withdrawn" || data().state === "refused"}
              fallback={
                <Note tone="attn" class="mt-6">
                  {w("purgeFirst")}
                </Note>
              }
            >
              <Ask source={data()} />
            </Show>
          </Show>
        )}
      </Loaded>
    </Page>
  );
}

/** Its short name is typed by hand: a purge is the one thing that nothing brings back. */
function useAsk(source: () => SourceView, done: string) {
  return useApiMutation<{ id: string; slug: string }, SourceView>({
    mutationFn: ({ id, slug }) => purgeSource(id, { slug }),
    record: source,
    permission: "source:purge",
    onSuccess: () => showToast(done),
  });
}

function Ask(props: { source: SourceView }): JSX.Element {
  const [isAsking, setAsking] = createSignal(false);
  const preview = useApiQuery<Preview>(() => {
    const { id } = props.source;
    return {
      queryKey: ["sources", id, "purge"],
      queryFn: async ({ signal }) => {
        const { tables, files, bytes } = await showSourcePurge(id, { signal });
        return { id, files, bytes, tables: tables.map((one) => ({ ...one, id: one.table })) };
      },
      isAlwaysOld: true,
    };
  });
  const purge = useAsk(() => props.source, w("purgeAsked"));
  return (
    <Loaded query={preview}>
      {(goes) => (
        <>
          <Section title={w("purgeGoes")}>
            <DefinitionList>
              <Definition label={w("documentsAndFiles")}>
                {goes().files === 0
                  ? w("purgeNoFiles")
                  : w("purgeFiles", {
                      count: format.number(goes().files),
                      size: formatBytes(goes().bytes, LOCALE),
                    })}
              </Definition>
              <For each={goes().tables} keyed={(one) => one.id}>
                {(one) => (
                  <Definition label={tableName(one().table)}>
                    {w(`effects.${one().effect}`, { count: format.number(one().rows) })}
                  </Definition>
                )}
              </For>
            </DefinitionList>
          </Section>
          <Stays />
          <div class="mt-8">
            <Button variant="danger" onClick={() => setAsking(true)}>
              {w("purgeAsk")}
            </Button>
          </div>
          <Confirm
            open={isAsking()}
            onOpenChange={setAsking}
            title={w("purgeAskTitle", { name: props.source.name })}
            text={w("purgeAskText")}
            action={w("purgeAsk")}
            danger
            typed={props.source.slug}
            save={purge}
            codes={codes}
            onConfirm={() => purge.mutate({ id: props.source.id, slug: props.source.slug })}
          />
        </>
      )}
    </Loaded>
  );
}

/** What a table holds, in words; one that a later version of the API adds has none yet. */
const tableName = (table: string): string =>
  Object.hasOwn(words.tables, table)
    ? words.tables[table as keyof typeof words.tables]
    : w("otherTable");

function Stays(): JSX.Element {
  return (
    <Section title={w("purgeStays")}>
      <ul class="list-disc ps-5">
        <For each={["names", "letters", "log", "blocks"] as const}>
          {(one) => <li>{w(`stays.${one}`)}</li>}
        </For>
      </ul>
      <p class="mt-2 text-ink-2">{w("purgeWhy")}</p>
    </Section>
  );
}

/** "3 minutes", in the largest unit that fits: nobody waits for seconds here. */
function lasted(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return w("underMinute");
  if (minutes < 60) {
    return minutes === 1 ? w("minutesOne") : w("minutes", { count: format.number(minutes) });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    return hours === 1 ? w("hoursOne") : w("hours", { count: format.number(hours) });
  }
  return w("daysMany", { count: format.number(Math.floor(hours / 24)) });
}

/** After it was asked for: since when, whether it is done, and once more when it hangs. */
function Asked(props: { source: SourceView }): JSX.Element {
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), ASK_AGAIN_MS);
  onCleanup(() => clearInterval(timer));
  const [isAsking, setAsking] = createSignal(false);
  /** Whoever started it again does not have to be offered that at once. */
  const [startedAt, setStartedAt] = createSignal(0);
  const again = useAsk(() => props.source, w("purgeAgainDone"));
  const start = async (): Promise<boolean> => {
    const { id, slug } = untrack(() => props.source);
    const isStarted = await again.mutate({ id, slug });
    if (isStarted) setStartedAt(Date.now());
    return isStarted;
  };
  const askedAt = (): number => Date.parse(props.source.purge_asked_at ?? "");
  const isDone = (): boolean => props.source.purged_at !== null;
  const hangs = (): boolean =>
    !isDone() && now() - Math.max(askedAt(), startedAt()) > HANGS_AFTER_MS;
  return (
    <>
      <Show
        when={isDone()}
        fallback={
          <Note tone="info" role="status">
            <p class="font-semibold">{w("purgeRunning")}</p>
            <p>{w("purgeRunningText")}</p>
          </Note>
        }
      >
        <Note tone="success" role="status">
          <p class="font-semibold">{w("purgeDone")}</p>
          <p>{w("purgeDoneText")}</p>
        </Note>
      </Show>
      <div class="mt-6">
        <DefinitionList>
          <Definition label={w("askedAt")}>
            <DateText value={props.source.purge_asked_at} />{" "}
            <TimeText value={props.source.purge_asked_at} />
          </Definition>
          <Definition label={w("doneAt")}>
            <Show
              when={props.source.purged_at}
              fallback={
                <>
                  {w("notDone")}
                  <span class="block text-small text-ink-2">
                    {w("since", { time: lasted(now() - askedAt()) })}
                  </span>
                </>
              }
            >
              {(at) => (
                <>
                  <DateText value={at()} /> <TimeText value={at()} />
                  <span class="block text-small text-ink-2">
                    {w("tookSo", { time: lasted(Date.parse(at()) - askedAt()) })}
                  </span>
                </>
              )}
            </Show>
          </Definition>
        </DefinitionList>
      </div>
      <Show when={hangs()}>
        <Note tone="attn" class="mt-6" wide>
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p>{w("purgeHangs")}</p>
            <Button size="small" onClick={() => setAsking(true)}>
              {w("purgeAgain")}
            </Button>
          </div>
        </Note>
      </Show>
      <Stays />
      <Confirm
        open={isAsking()}
        onOpenChange={setAsking}
        title={w("purgeAgainTitle", { name: props.source.name })}
        text={w("purgeAgainText")}
        action={w("purgeAgain")}
        danger
        typed={props.source.slug}
        save={again}
        codes={codes}
        onConfirm={start}
      />
    </>
  );
}
