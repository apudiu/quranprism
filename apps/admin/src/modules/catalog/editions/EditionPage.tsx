import {
  disableEdition,
  enableEdition,
  getEdition,
  publishEdition,
  showEditionInDemo,
  type EditionView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { createTranslator } from "@qp/ui";
import { Note } from "@qp/ui/feedback";
import { Button, Definition, DefinitionList, Section, type PageAction } from "@qp/ui/foundation";
import { FileText, Pencil } from "@qp/ui/icons";
import { Confirm, showToast } from "@qp/ui/overlay";
import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createMemo, createSignal, untrack } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { Loaded, isGone } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { Allowed } from "~/components/catalog/Allowed";
import { Blocks } from "~/components/catalog/Blocks";
import { EditionTexts } from "~/components/catalog/EditionTexts";
import { Lacks, lacksIn } from "~/components/catalog/Missing";
import { EditionState } from "~/components/catalog/State";
import { useMay } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import { allowedNow, blockedIn } from "~/lib/catalog/allowed";
import { languageName } from "~/lib/catalog/language-name";
import {
  isBlockedEverywhere,
  lacksOf,
  onlyForNewest,
  useGround,
  useWordsOfNewest,
  type Ground,
  type Lack,
  type Words,
} from "~/lib/catalog/ground";
import { t } from "~/lib/i18n";
import { c, whereText } from "~/lib/catalog/text";

import { EditionForm } from "./EditionForm";
import { words } from "./messages.en";

const w = createTranslator(words);
const LIST = "/editions";

type Move = "publish" | "demo" | "disable" | "enable";

/** What the API lets follow on a state. */
const NEXT: Record<EditionView["state"], Move[]> = {
  draft: ["publish", "demo", "disable"],
  demo: ["publish", "disable"],
  published: ["disable"],
  disabled: ["enable"],
};

/** One Edition: whether listeners get it, what is missing for that, and what it is. */
export default function EditionPage() {
  const params = useParams<{ id: string }>();
  const may = useMay();
  const [open, setOpen] = createSignal<"edit" | Move>();
  const edition = useApiQuery<EditionView>(() => {
    const { id } = params;
    return { queryKey: ["editions", id], queryFn: ({ signal }) => getEdition(id, { signal }) };
  });

  // Whether it may be offered is the business of its Source, which not everybody may see.
  const { mayRead, source, ground } = useGround(() => edition.data);
  // Its text may count for listeners only while it is the newest one, which publishing the Edition does not ask.
  const newest = useWordsOfNewest(
    () => edition.data,
    () => ground.data,
    () => ground.data?.texts.filter((one) => one.state === "published") ?? [],
  );
  const lacks = createMemo((): Lack[] | undefined => {
    const { data } = ground;
    return data && edition.data ? lacksOf(edition.data, data) : undefined;
  });
  /** Where listeners get it once it is published, when that can be told. */
  const where = createMemo((): string | undefined => {
    const { data } = ground;
    const one = edition.data;
    if (!data || !one) return undefined;
    const grants = allowedNow(data.source, data.records, {
      edition: one.id,
      blocked: blockedIn(data.blocks, { source: data.source.id, edition: one.id }),
    }).get("text_display");
    return grants?.map((grant) => whereText(grant.where)).join("; ");
  });

  const move = useApiMutation<{ id: string; to: Move }, EditionView>({
    mutationFn: ({ id, to }) => {
      if (to === "publish") return publishEdition(id);
      if (to === "demo") return showEditionInDemo(id);
      return to === "disable" ? disableEdition(id) : enableEdition(id);
    },
    record: () => edition.data,
    onSuccess: (_, { to }) => showToast(w(`${to}Done`)),
  });
  /** Its deletion was asked for: the API takes no change any more. */
  const isFinal = (): boolean => source.data !== undefined && source.data.purge_asked_at !== null;
  const mayMove = (to: Move): boolean =>
    !isFinal() && may(to === "publish" || to === "demo" ? "edition:publish" : "translator:disable");

  const actions = (): PageAction[] => {
    const { data } = edition;
    if (!data || isGone(edition.error)) return [];
    const next = NEXT[data.state].filter(mayMove);
    return [
      // Not while something is missing: the page says what, and where to put it right.
      ...(next.includes("publish") && (lacks()?.length === 0 || !mayRead())
        ? [{ label: w("publish"), onSelect: () => void setOpen("publish") }]
        : []),
      ...(next.includes("enable")
        ? [{ label: w("enable"), onSelect: () => void setOpen("enable") }]
        : []),
      ...(may("translator:update") && !isFinal()
        ? [
            {
              label: w("edit"),
              icon: Pencil,
              variant: "secondary" as const,
              onSelect: () => void setOpen("edit"),
            },
          ]
        : []),
      ...(next.includes("demo")
        ? [{ label: w("demo"), inMenu: true, onSelect: () => void setOpen("demo") }]
        : []),
      ...(may("audit_log:view")
        ? [
            {
              label: c("history"),
              icon: FileText,
              href: `/audit-log?edition=${data.id}`,
              inMenu: true,
            },
          ]
        : []),
      ...(next.includes("disable")
        ? [
            {
              label: w("disable"),
              variant: "danger" as const,
              onSelect: () => void setOpen("disable"),
              inMenu: true,
            },
          ]
        : []),
    ];
  };

  const asked = (): Move => {
    const what = open();
    return what === undefined || what === "edit" ? "publish" : what;
  };
  const text = (): string => {
    const place = where();
    if (asked() !== "publish") return w(`${asked() as Exclude<Move, "publish">}Text`);
    return place ? w("publishText", { where: place }) : w("publishTextUnknown");
  };
  /** What the API found missing when it was asked to publish: more than the page knew. */
  const [refused, setRefused] = createSignal<{ id: string; lacks: Lack[] }>();
  const confirm = async (id: string, to: Move): Promise<boolean> => {
    setRefused(undefined);
    if (await move.mutate({ id, to })) return true;
    const missing = lacksIn(untrack(() => move.error));
    if (missing.length === 0) return false;
    // The page says it from here on, with the ways to put it right, and not the box.
    setRefused({ id, lacks: missing });
    setOpen(undefined);
    ground.refetch();
    return false;
  };

  return (
    <Page
      title={w("edition")}
      heading={isGone(edition.error) ? undefined : edition.data?.title}
      meta={
        <Show when={!isGone(edition.error) && edition.data}>
          {(data) => <EditionState state={data().state} />}
        </Show>
      }
      back={{ href: LIST, label: w("back") }}
      actions={actions()}
    >
      <Loaded query={edition} back={<Button href={LIST}>{w("back")}</Button>}>
        {(data) => (
          <>
            <Show when={refused()?.id === data().id && refused()}>
              {(last) => (
                <Note tone="danger" role="alert" class="mb-6">
                  {w("publishMissing")}
                  <Lacks lacks={last().lacks} edition={data()} texts={ground.data?.texts} />
                </Note>
              )}
            </Show>
            <Show when={data().state === "disabled"}>
              <Note tone="info">{w("disabledNote")}</Note>
            </Show>
            <Show
              when={mayRead()}
              fallback={
                <p class="max-w-prose text-ink-2">
                  {w("noSourceRight")}{" "}
                  <Show when={NEXT[data().state].includes("publish") && may("edition:publish")}>
                    {w("cannotTell")}
                  </Show>
                </p>
              }
            >
              <Loaded query={ground}>
                {(all) => (
                  <>
                    <Standing
                      edition={data()}
                      ground={all()}
                      lacks={lacks() ?? []}
                      words={newest.words()}
                      onRetry={newest.refetch}
                    />
                    <Section title={w("allowed")}>
                      <Allowed
                        source={all().source}
                        records={all().records}
                        blocks={all().blocks}
                        edition={data().id}
                      />
                    </Section>
                    <Blocks
                      kind="edition"
                      id={data().id}
                      source={data().source_id}
                      isFinal={isFinal()}
                    />
                  </>
                )}
              </Loaded>
            </Show>
            <EditionTexts edition={data()} isFinal={isFinal()} />
            <Section title={w("whatItIs")}>
              <Facts edition={data()} />
            </Section>
            <EditionForm
              open={open() === "edit"}
              onOpenChange={(is) => setOpen(is ? "edit" : undefined)}
              edition={data()}
            />
            <Confirm
              open={open() !== undefined && open() !== "edit"}
              onOpenChange={(is) => {
                if (!is) setOpen(undefined);
              }}
              title={w(`${asked()}Title`, { title: data().title })}
              text={text()}
              action={w(asked())}
              danger={asked() === "disable"}
              save={move}
              codes={{
                permission_missing: w("publishMissing"),
                wrong_state: w("wrongState"),
                source_purged: c("sourceDeleted"),
              }}
              onConfirm={() => confirm(data().id, asked())}
            />
          </>
        )}
      </Loaded>
    </Page>
  );
}

/** Whether it can be published, or whether listeners really get what is published. */
function Standing(props: {
  edition: EditionView;
  ground: Ground;
  lacks: Lack[];
  words: Words;
  onRetry: () => void;
}): JSX.Element {
  const may = useMay();
  const isPublished = (): boolean => props.edition.state === "published";
  const isNowhere = (): boolean => isBlockedEverywhere(props.edition, props.ground, props.words);
  return (
    <>
      <Show when={isPublished() && (props.lacks.length > 0 || isNowhere())}>
        <Note tone="danger">
          {w("notOffered")}
          <Show when={props.lacks.length > 0} fallback={<> {w("offeredNowhere")}</>}>
            <Lacks lacks={props.lacks} edition={props.edition} texts={props.ground.texts} />
          </Show>
        </Note>
      </Show>
      <Show when={props.edition.state === "draft" || props.edition.state === "demo"}>
        <Section title={w("before")}>
          <Show
            when={props.lacks.length > 0}
            fallback={
              <Note tone="success">{may("edition:publish") ? w("ready") : w("readyNoRight")}</Note>
            }
          >
            <Note tone="attn">
              {w("notReady")}
              <Lacks lacks={props.lacks} edition={props.edition} texts={props.ground.texts} />
            </Note>
          </Show>
        </Section>
      </Show>
      <Show when={props.edition.state !== "demo" && props.words === "other"}>
        <Note tone="danger" class="mt-4">
          {onlyForNewest(props.edition, props.ground) === "all"
            ? c("newest.edition")
            : c("newest.partly")}
        </Note>
      </Show>
      <Show when={props.edition.state !== "demo" && props.words === "unknown"}>
        <Note tone="attn" class="mt-4">
          <p>{c("newest.editionUnknown")}</p>
          <div class="mt-2">
            <Button size="small" onClick={() => props.onRetry()}>
              {t("shell.tryAgain")}
            </Button>
          </div>
        </Note>
      </Show>
    </>
  );
}

function Facts(props: { edition: EditionView }): JSX.Element {
  const none = (): JSX.Element => <span class="text-ink-2">{w("none")}</span>;
  return (
    <DefinitionList>
      <Definition label={w("source")}>
        <AppLink
          href={`/sources/${props.edition.source_id}`}
          otherwise={<bdi>{props.edition.source_name}</bdi>}
        >
          <bdi>{props.edition.source_name}</bdi>
        </AppLink>
      </Definition>
      <Definition label={w("translator")}>
        <AppLink
          href={`/translators/${props.edition.translator_id}`}
          otherwise={<bdi>{props.edition.translator_name}</bdi>}
        >
          <bdi>{props.edition.translator_name}</bdi>
        </AppLink>
      </Definition>
      <Definition label={w("language")}>{languageName(props.edition.language)}</Definition>
      <Definition label={w("slug")}>{props.edition.slug}</Definition>
      <Definition label={w("year")}>
        <Show when={props.edition.year} fallback={none()}>
          {(year) => String(year())}
        </Show>
      </Definition>
      <Definition label={w("editionName")}>
        <Show when={props.edition.edition} fallback={none()}>
          {(name) => <bdi>{name()}</bdi>}
        </Show>
      </Definition>
      <Definition label={w("isbn")}>{props.edition.isbn || none()}</Definition>
      <Definition label={w("reviser")}>
        <Show when={props.edition.reviser} fallback={none()}>
          {(name) => <bdi>{name()}</bdi>}
        </Show>
      </Definition>
      <Definition label={w("numbering")}>
        {props.edition.numbering === "standard" ? w("numberingStandard") : w("numberingOther")}
      </Definition>
    </DefinitionList>
  );
}
