import {
  getEdition,
  publishTextVersion,
  refuseTextVersion,
  withdrawTextVersion,
  type EditionView,
  type TextVersionView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Note, SkeletonLines } from "@qp/ui/feedback";
import { ReasonDialog } from "@qp/ui/form/inputs";
import { Button, Section, type PageAction } from "@qp/ui/foundation";
import { FileText } from "@qp/ui/icons";
import { Confirm, showToast } from "@qp/ui/overlay";
import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Match, Show, Switch, createMemo, createSignal, untrack } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { ErrorNotice } from "~/components/ErrorNotice";
import { Loaded, isGone } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { Lacks, lacksIn } from "~/components/catalog/Missing";
import { TextState } from "~/components/catalog/State";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import {
  isBlockedEverywhere,
  lacksOf,
  lacksOfText,
  onlyForNewest,
  useGround,
  useWordsOfNewest,
  type Ground,
  type Lack,
  type Words,
} from "~/lib/catalog/ground";
import { c } from "~/lib/catalog/text";
import { useTextVersion, versionName } from "~/lib/catalog/texts";
import { format, t } from "~/lib/i18n";

import { FileButton } from "./FileButton";
import { Problems } from "./Problems";
import { TextFacts } from "./TextFacts";
import { Versions } from "./Versions";
import { Working } from "./Working";
import { words } from "./messages.en";

const w = createTranslator(words);
const LIST = "/texts";

/** What the API lets follow on a state. */
const REFUSABLE: readonly TextVersionView["state"][] = [
  "importing",
  "checking",
  "building",
  "draft",
  "withdrawn",
];
const isBeforePublishing = (version: TextVersionView): boolean =>
  version.state === "draft" || version.state === "withdrawn";

/** One text: what it waits for, and what was decided about it. */
export default function TextPage() {
  const params = useParams<{ id: string }>();
  const may = useMay();
  const [open, setOpen] = createSignal<"publish" | "withdraw" | "refuse">();
  const version = useTextVersion(() => params.id);
  const edition = useApiQuery<EditionView>(() => {
    const id = version.data?.edition_id;
    return {
      queryKey: ["editions", id],
      queryFn: ({ signal }) => getEdition(id ?? "", { signal }),
      enabled: id !== undefined,
    };
  });
  const { mayRead, ground } = useGround(() => edition.data);
  const newest = useWordsOfNewest(
    () => edition.data,
    () => ground.data,
    () => (version.data ? [version.data] : []),
  );
  const lacks = createMemo((): Lack[] | undefined => {
    const [one, of, all] = [version.data, edition.data, ground.data];
    return one && of && all && newest.words() !== "reading"
      ? lacksOfText(one, of, all, newest.words())
      : undefined;
  });
  /** In a demo its text needs no permission yet, so it does not matter which one that is. */
  const isUnknown = (): boolean =>
    newest.words() === "unknown" && edition.data !== undefined && edition.data.state !== "demo";

  const publish = useApiMutation<string, TextVersionView>({
    mutationFn: (id) => publishTextVersion(id),
    permission: "edition:publish",
    record: () => version.data,
    onSuccess: () => showToast(w("publishDone")),
  });
  const withdraw = useApiMutation<{ id: string; reason: string }, TextVersionView>({
    mutationFn: ({ id, reason }) => withdrawTextVersion(id, { reason }),
    permission: "edition:publish",
    onSuccess: () => showToast(w("withdrawDone")),
  });
  const refuse = useApiMutation<{ id: string; reason: string }, TextVersionView>({
    mutationFn: ({ id, reason }) => refuseTextVersion(id, { reason }),
    permission: "edition:import_text",
    onSuccess: () => showToast(w("refuseDone")),
  });

  /** What the API found missing when it was asked to publish: more than the page knew. */
  const [refused, setRefused] = createSignal<{ id: string; lacks: Lack[] }>();
  const confirm = async (id: string): Promise<boolean> => {
    setRefused(undefined);
    if (await publish.mutate(id)) return true;
    const missing = lacksIn(untrack(() => publish.error));
    if (missing.length === 0) return false;
    setRefused({ id, lacks: missing });
    setOpen(undefined);
    ground.refetch();
    newest.refetch();
    return false;
  };

  const actions = (): PageAction[] => {
    const { data } = version;
    if (!data || isGone(version.error)) return [];
    const mayImport = may("edition:import_text");
    const mayPublish = may("edition:publish");
    const base = `/texts/${data.id}`;
    return [
      ...(data.state === "checking" && mayImport
        ? [
            {
              label: data.open_findings > 0 ? w("answer") : w("endQuestions"),
              href: `${base}/questions`,
            },
          ]
        : []),
      ...(isBeforePublishing(data) && data.surahs_to_compare > 0 && mayImport
        ? [{ label: w("doCompare"), href: `${base}/surahs` }]
        : []),
      // Not while something is missing: the page says what, and where to put it right.
      ...(isBeforePublishing(data) &&
      data.surahs_to_compare === 0 &&
      mayPublish &&
      ((lacks()?.length === 0 && !isUnknown()) || !mayRead())
        ? [{ label: w("publish"), onSelect: () => void setOpen("publish") }]
        : []),
      ...(may("audit_log:view")
        ? [
            {
              label: c("history"),
              icon: FileText,
              variant: "secondary" as const,
              href: `/audit-log?text_version=${data.id}`,
              inMenu: true,
            },
          ]
        : []),
      ...(data.state === "published" && mayPublish
        ? [
            {
              label: w("withdraw"),
              variant: "danger" as const,
              onSelect: () => void setOpen("withdraw"),
              inMenu: true,
            },
          ]
        : []),
      ...(REFUSABLE.includes(data.state) && mayImport
        ? [
            {
              label: w("refuse"),
              variant: "danger" as const,
              onSelect: () => void setOpen("refuse"),
              inMenu: true,
            },
          ]
        : []),
    ];
  };

  const close = (is: boolean): void => {
    if (!is) setOpen(undefined);
  };
  const number = (): string => version.data?.version ?? "";
  return (
    <Page
      title={w("text")}
      heading={isGone(version.error) || !version.data ? undefined : versionName(version.data)}
      meta={
        <Show when={!isGone(version.error) && version.data}>
          {(data) => <TextState state={data().state} />}
        </Show>
      }
      back={
        version.data
          ? { href: `/editions/${version.data.edition_id}`, label: w("toEdition") }
          : { href: LIST, label: w("back") }
      }
      actions={actions()}
    >
      <Loaded query={version} back={<Button href={LIST}>{w("back")}</Button>}>
        {(data) => (
          <>
            <Show when={edition.data}>
              {(of) => (
                <p>
                  {w("of")}{" "}
                  <AppLink href={`/editions/${of().id}`} inText>
                    <bdi>{of().title}</bdi>
                  </AppLink>
                  <bdi class="block text-ink-2">{w("by", { name: of().translator_name })}</bdi>
                </p>
              )}
            </Show>
            <Show when={refused()?.id === data().id && refused()}>
              {(last) => (
                <Note tone="danger" role="alert" class="mt-6">
                  {w("publishMissing")}
                  <Show when={edition.data}>
                    {(of) => <Lacks lacks={last().lacks} edition={of()} version={data().id} />}
                  </Show>
                </Note>
              )}
            </Show>
            <Switch>
              <Match when={data().state === "importing" || data().state === "building"}>
                <Working version={data()} />
              </Match>
              <Match when={data().state === "checking"}>
                <Questions version={data()} />
              </Match>
              <Match when={data().state === "refused"}>
                <Ended version={data()} text={w("refusedText")} />
              </Match>
            </Switch>
            <Show when={data().problems.length > 0}>
              <Problems version={data()} />
            </Show>
            <Show when={isBeforePublishing(data())}>
              <Show when={data().state === "withdrawn"}>
                <Ended version={data()} text={w("withdrawnText")} />
              </Show>
              <Section title={w("before")}>
                <Show
                  when={mayRead()}
                  fallback={
                    <p class="max-w-prose text-ink-2">
                      {w("noSourceRight")}{" "}
                      <Show when={may("edition:publish")}>{w("cannotTell")}</Show>
                    </p>
                  }
                >
                  <Show
                    when={!edition.error || edition.data}
                    fallback={
                      <ErrorNotice
                        message={w("editionFailed")}
                        error={edition.error}
                        onRetry={() => edition.refetch()}
                      />
                    }
                  >
                    <Loaded query={ground}>
                      {(all) => (
                        <Show when={lacks()} fallback={<SkeletonLines count={2} />}>
                          {(missing) => (
                            <>
                              <Show when={isUnknown()}>
                                <NewestUnknown onRetry={newest.refetch} />
                              </Show>
                              <Show when={missing().length === 0 && !isUnknown()}>
                                <Note tone="success">
                                  {may("edition:publish") ? w("ready") : w("readyNoRight")}
                                </Note>
                              </Show>
                              <Show when={missing().length > 0}>
                                <Note tone="attn">
                                  {w("notReady")}
                                  <Show when={edition.data}>
                                    {(of) => (
                                      <Lacks lacks={missing()} edition={of()} version={data().id} />
                                    )}
                                  </Show>
                                </Note>
                              </Show>
                              <Partly
                                edition={edition.data}
                                ground={all()}
                                words={newest.words()}
                              />
                            </>
                          )}
                        </Show>
                      )}
                    </Loaded>
                  </Show>
                </Show>
              </Section>
              <Comparing version={data()} />
            </Show>
            <Show when={data().state === "published"}>
              <Show when={mayRead() && (edition.error ?? ground.error)}>
                {(error) => (
                  <div class="mt-6">
                    <ErrorNotice
                      message={w("offeredUnknown")}
                      error={error()}
                      onRetry={() => {
                        if (edition.error) edition.refetch();
                        else ground.refetch();
                      }}
                    />
                  </div>
                )}
              </Show>
              <Show when={ground.data && edition.data}>
                {(of) => (
                  <>
                    <Offered
                      edition={of()}
                      lacks={[
                        ...lacksOf(of(), ground.data!),
                        ...(newest.words() === "other" &&
                        onlyForNewest(of(), ground.data!) === "all" &&
                        of().state !== "demo"
                          ? (["newest"] as const)
                          : []),
                      ]}
                      isNowhere={isBlockedEverywhere(of(), ground.data!, newest.words())}
                    />
                    <Show when={isUnknown()}>
                      <NewestUnknown onRetry={newest.refetch} />
                    </Show>
                    <Partly edition={of()} ground={ground.data} words={newest.words()} />
                  </>
                )}
              </Show>
              <Comparing version={data()} />
            </Show>
            <Show when={data().findings > 0 && data().passed_at}>
              <Section
                title={w("questions")}
                action={
                  <AppLink href={`/texts/${data().id}/questions`}>{w("seeQuestions")}</AppLink>
                }
              >
                <p class="text-ink-2">
                  {w("questionsWere", { all: format.number(data().findings) })}
                </p>
              </Section>
            </Show>
            <Versions version={data()} />
            <Section title={w("whatItIs")} action={<FileButton version={data()} />}>
              <TextFacts version={data()} edition={edition.data} texts={ground.data?.texts} />
            </Section>

            <Confirm
              open={open() === "publish"}
              onOpenChange={close}
              title={w("publishTitle", { version: number() })}
              text={w("publishText")}
              action={w("publish")}
              save={publish}
              codes={{
                permission_missing: w("publishMissing"),
                not_compared: c("missing.comparison"),
                wrong_state: w("wrongState"),
                text_damaged: w("notAsImported"),
                source_purged: c("sourceDeleted"),
              }}
              onConfirm={() => confirm(data().id)}
            />
            <ReasonDialog
              open={open() === "withdraw"}
              onOpenChange={close}
              record={data()}
              title={w("withdrawTitle", { version: number() })}
              text={w("withdrawText")}
              action={w("withdraw")}
              danger
              hint={w("reasonHint")}
              save={withdraw}
              codes={{ wrong_state: w("wrongState") }}
              onReason={(reason, { id }) => withdraw.mutate({ id, reason })}
            />
            <ReasonDialog
              open={open() === "refuse"}
              onOpenChange={close}
              record={data()}
              title={number() ? w("refuseTitle", { version: number() }) : w("refuseUnknown")}
              text={w("refuseText")}
              action={w("refuse")}
              danger
              hint={w("reasonHint")}
              save={refuse}
              codes={{ wrong_state: w("wrongState") }}
              onReason={(reason, { id }) => refuse.mutate({ id, reason })}
            />
          </>
        )}
      </Loaded>
    </Page>
  );
}

function Questions(props: { version: TextVersionView }): JSX.Element {
  const may = useMay();
  return (
    <Section
      title={w("questions")}
      action={
        <Show when={!may("edition:import_text")}>
          <AppLink href={`/texts/${props.version.id}/questions`}>{w("seeQuestions")}</AppLink>
        </Show>
      }
    >
      <Note tone="attn">
        {props.version.open_findings > 0
          ? w("questionsLeft", {
              open: format.number(props.version.open_findings),
              all: format.number(props.version.findings),
            })
          : w("questionsNone")}
      </Note>
      <p class="mt-2 max-w-prose text-ink-2">{w("questionsWhy")}</p>
    </Section>
  );
}

function Ended(props: { version: TextVersionView; text: string }): JSX.Element {
  return (
    <Note tone="info" class="mt-6">
      {props.text}
      <Show when={props.version.reason}>
        {(reason) => (
          <>
            {" "}
            <bdi class="whitespace-pre-wrap">{w("reasonWas", { reason: reason() })}</bdi>
          </>
        )}
      </Show>
    </Note>
  );
}

function Comparing(props: { version: TextVersionView }): JSX.Element {
  const left = (): number => props.version.surahs_to_compare;
  return (
    <Section
      title={w("compare")}
      action={<AppLink href={`/texts/${props.version.id}/surahs`}>{w("seeCompare")}</AppLink>}
    >
      <p>
        {left() === 0
          ? w("compareDone")
          : left() === 1
            ? w("compareLeftOne")
            : w("compareLeft", { open: format.number(left()) })}
      </p>
      <p class="mt-1 max-w-prose text-ink-2">{w("compareWhy")}</p>
    </Section>
  );
}

/** What cannot be known is said, and never taken for being in order. */
function NewestUnknown(props: { onRetry: () => void }): JSX.Element {
  return (
    <Note tone="attn" class="mt-4">
      <p>{c("newest.unknown")}</p>
      <div class="mt-2">
        <Button size="small" onClick={() => props.onRetry()}>
          {t("shell.tryAgain")}
        </Button>
      </div>
    </Note>
  );
}

function Partly(props: {
  edition: EditionView | undefined;
  ground: Ground | undefined;
  words: Words;
}): JSX.Element {
  return (
    <Show
      when={
        props.words === "other" &&
        props.edition &&
        props.ground &&
        onlyForNewest(props.edition, props.ground) === "partly"
      }
    >
      <Note tone="attn" class="mt-4">
        {c("newest.partly")}
      </Note>
    </Show>
  );
}

/** Whether listeners really get what is published. */
function Offered(props: { edition: EditionView; lacks: Lack[]; isNowhere: boolean }): JSX.Element {
  return (
    <>
      <Show when={props.edition.state !== "published"}>
        <Note tone="attn" class="mt-6">
          {w("editionNotPublished")}{" "}
          <AppLink href={`/editions/${props.edition.id}`} inText>
            {c("goEdition")}
          </AppLink>
        </Note>
      </Show>
      <Show
        when={
          props.edition.state === "published" || props.lacks.includes("newest")
            ? props.lacks.length > 0 || props.isNowhere
            : false
        }
      >
        <Note tone="danger" class="mt-6">
          {w("notOffered")}
          <Show when={props.lacks.length > 0} fallback={<> {w("offeredNowhere")}</>}>
            <Lacks lacks={props.lacks} edition={props.edition} />
          </Show>
        </Note>
      </Show>
    </>
  );
}
