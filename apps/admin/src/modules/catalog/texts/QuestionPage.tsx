import { getEdition, type EditionView, type TextFindingView } from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { EmptyState, Note } from "@qp/ui/feedback";
import { Button } from "@qp/ui/foundation";
import { useLocation, useNavigate, useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show, createEffect, createMemo, createSignal, untrack } from "solid-js";

import { AppLink } from "~/components/AppLink";
import { Loaded } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useMay } from "~/lib/account";
import { c } from "~/lib/catalog/text";
import { useSurahs, useTextVersion } from "~/lib/catalog/texts";
import { format } from "~/lib/i18n";

import { AnswerForm } from "./AnswerForm";
import { AnswerWas } from "./AnswerWas";
import { Around, Finding, isLost } from "./Finding";
import { useAnyOpen, useNextOpen, useQuestion } from "./question-queries";
import { askedIn, placeText, q, questionHref, type Question } from "./questions";

/** One question, by its place among those that are alike. */
export default function QuestionPage() {
  const params = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const may = useMay();
  const version = useTextVersion(() => params.id);
  const edition = useApiQuery<EditionView>(() => {
    const id = version.data?.edition_id;
    return {
      queryKey: ["editions", id],
      queryFn: ({ signal }) => getEdition(id ?? "", { signal }),
      enabled: id !== undefined,
    };
  });
  const surahs = useSurahs();
  const asked = createMemo(() => askedIn(location.search));
  const question = useQuestion(() => params.id, asked);
  const findNext = useNextOpen();
  const findOther = useAnyOpen();
  const list = (): string => `/texts/${params.id}/questions`;
  const surahName = (one: TextFindingView): string =>
    surahs.data?.find(({ number }) => number === one.surah)?.name ?? "";
  const mayAnswer = (): boolean => version.data?.state === "checking" && may("edition:import_text");

  const goOn = async (done: Question): Promise<void> => {
    const { id } = untrack(() => ({ id: params.id }));
    const at = await findNext({ version: id, group: done.among, at: done.at }).catch(
      () => done.at + 1,
    );
    // They may have gone elsewhere meanwhile, and stay there.
    const isStillHere = (): boolean => untrack(() => question.data)?.finding.id === done.finding.id;
    if (!isStillHere()) return;
    if (at !== null) {
      navigate(questionHref(id, { ...done.among, at }));
      return;
    }
    const other = await findOther(id).catch(() => null);
    if (!isStillHere()) return;
    navigate(
      other
        ? questionHref(id, { kind: other.kind, pattern: other.pattern, finding: other.id })
        : `/texts/${id}/questions`,
    );
  };

  let heading: HTMLHeadingElement | undefined;
  let shown: string | undefined;
  // The address says the next question and the page stays the same one: nobody else moves the focus.
  createEffect(
    () => question.data?.finding.id,
    (id) => {
      if (id === undefined) return;
      const isNext = shown !== undefined && shown !== id;
      shown = id;
      if (isNext) heading?.focus();
    },
  );

  return (
    <Page title={q("one")} width="wide" back={{ href: list(), label: q("toList") }}>
      <Loaded query={version} back={<Button href="/texts">{q("toText")}</Button>}>
        {() => (
          <Loaded query={question} back={<Button href={list()}>{q("toList")}</Button>}>
            {(data) => (
              <For each={[data()]} keyed={(one) => one.finding.id}>
                {() => (
                  <>
                    <Turn version={params.id} question={data()} />
                    <h2
                      ref={(el) => {
                        heading = el;
                      }}
                      tabindex="-1"
                      class="mt-4 text-heading outline-none"
                    >
                      {q(`kinds.${data().finding.kind}`)}
                    </h2>
                    <p class="text-ink-2">
                      <bdi>{placeText(data().finding)}</bdi> <bdi>{surahName(data().finding)}</bdi>
                    </p>
                    <Show when={version.data?.has_mapping}>
                      <Note tone="info" class="mt-2">
                        {q("mapping")}
                      </Note>
                    </Show>
                    <div class="mt-4 grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
                      <div class="min-w-0">
                        <p class="max-w-prose font-semibold">{askText(data().finding)}</p>
                        <Finding finding={data().finding} lang={edition.data?.language ?? "und"} />
                      </div>
                      <div class="min-w-0 lg:row-span-2">
                        <Answering
                          version={params.id}
                          question={data()}
                          lang={edition.data?.language ?? "und"}
                          mayAnswer={mayAnswer() && !isLost(data().finding)}
                          isOver={version.data?.state !== "checking"}
                          onDone={() => void goOn(data())}
                          onOld={() => question.refetch()}
                        />
                      </div>
                      <div class="min-w-0">
                        <Around
                          version={params.id}
                          finding={data().finding}
                          lang={edition.data?.language ?? "und"}
                        />
                      </div>
                    </div>
                  </>
                )}
              </For>
            )}
          </Loaded>
        )}
      </Loaded>
      <Show when={question.data === null}>
        <EmptyState text={q("noQuestions")} action={<Button href={list()}>{q("toList")}</Button>} />
      </Show>
    </Page>
  );
}

const askText = (finding: TextFindingView): string =>
  finding.kind === "shifted"
    ? q("asks.shifted", {
        count: format.number((finding.ayah_to ?? 0) - (finding.ayah_from ?? 0) + 1),
      })
    : q(`asks.${finding.kind}`);

/** "3 of 40", and the ways to the questions beside it. */
function Turn(props: { version: string; question: Question }): JSX.Element {
  const beside = (by: number): string | undefined => {
    const { among, at, total } = props.question;
    return at + by < 0 || at + by >= total
      ? undefined
      : questionHref(props.version, { ...among, at: at + by });
  };
  return (
    <nav aria-label={q("title")} class="flex flex-wrap items-center gap-2">
      <Show when={beside(-1)}>
        {(href) => (
          <Button size="small" href={href()}>
            {q("previous")}
          </Button>
        )}
      </Show>
      <Show when={beside(1)}>
        {(href) => (
          <Button size="small" href={href()}>
            {q("next")}
          </Button>
        )}
      </Show>
      <span class="figures text-small text-ink-2">
        {q("position", {
          at: format.number(props.question.at + 1),
          all: format.number(props.question.total),
        })}
      </span>
    </nav>
  );
}

/** The answer that is there, and the form for one. */
function Answering(props: {
  version: string;
  question: Question;
  lang: string;
  mayAnswer: boolean;
  isOver: boolean;
  onDone: () => void;
  onOld: () => void;
}): JSX.Element {
  const may = useMay();
  const isAnswered = (): boolean => props.question.finding.answered_at !== null;
  // Each question has its own: the page is made anew for the next.
  const [isOpen, setOpen] = createSignal(!untrack(isAnswered));
  /** Whoever once had the form keeps it with what was typed, also when nothing can be saved any more. */
  const hadForm = createMemo<boolean>((had) => had === true || (props.mayAnswer && isOpen()));
  const stopped = (): string | undefined =>
    props.mayAnswer ? undefined : props.isOver ? q("overMeanwhile") : q("rightGone");
  return (
    <>
      <Show when={isAnswered()}>
        <div class="mb-6">
          <AnswerWas finding={props.question.finding} lang={props.lang} />
          <Show when={may("audit_log:view")}>
            <p class="mt-2 text-small">
              <AppLink href={`/audit-log?finding=${props.question.finding.id}`}>
                {c("history")}
              </AppLink>
            </p>
          </Show>
          <Show when={props.mayAnswer && !isOpen()}>
            <div class="mt-4">
              <Button onClick={() => void setOpen(true)}>{q("change")}</Button>
            </div>
          </Show>
        </div>
      </Show>
      <Show when={props.isOver && !(hadForm() && isOpen())}>
        <p class="text-ink-2">{q("over")}</p>
      </Show>
      <Show when={hadForm() && isOpen()}>
        <AnswerForm
          version={props.version}
          question={props.question}
          lang={props.lang}
          onDone={props.onDone}
          onOld={props.onOld}
          stopped={stopped()}
          onKeep={isAnswered() ? () => void setOpen(false) : undefined}
        />
      </Show>
    </>
  );
}
