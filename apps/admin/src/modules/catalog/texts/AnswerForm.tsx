import {
  answerTextFinding,
  type AnswerTextFindingRequest,
  type ReceivedText,
  type TextFindingView,
  type TextRun,
  type UnclearPlace,
} from "@qp/api-client";
import { Note } from "@qp/ui/feedback";
import {
  Field,
  Form,
  FormActions,
  FormErrors,
  RadioGroup,
  SubmitButton,
  TextArea,
  useForm,
  type FormCodes,
} from "@qp/ui/form";
import { Button } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import {
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from "solid-js";

import { AppLink } from "~/components/AppLink";
import { ErrorNotice } from "~/components/ErrorNotice";
import { useApiMutation } from "~/lib/api-mutation";
import { whereTo } from "~/lib/catalog/signs";
import { ayahText } from "~/lib/catalog/texts";

import { Added, extentOf } from "./Added";
import { isLost } from "./Finding";
import { Pieces } from "./Pieces";
import { useQuestionNow } from "./question-queries";
import {
  hasOnlySign,
  isSame,
  isYesKind,
  nameOfPlace,
  passagesOf,
  q,
  type Question,
  type YesKind,
} from "./questions";

const codes: FormCodes = {
  read_differently: q("readDifferently"),
  wrong_state: q("wrongState"),
};

/** What stands in the way of a save that was not even tried. */
type Stop = "meanwhile" | "moved" | { error: unknown };

/**
 * One answer to one question. Nothing is chosen, nothing is written into the reason, and what is
 * sent goes to the question that the form was opened for, also when the page shows another by then.
 */
export function AnswerForm(props: {
  version: string;
  question: Question;
  lang: string;
  onDone: () => void;
  /** Where an answer is there already. */
  onKeep?: () => void;
  /** The question has to be read again. */
  onOld: () => void;
  /** Why it cannot be saved any more. What was typed stays, to be read or taken along. */
  stopped?: string;
}): JSX.Element {
  const finding = (): TextFindingView => props.question.finding;
  const texts = (): ReceivedText[] => finding().details.texts ?? [];
  const readAgain = useQuestionNow();
  const [stop, setStop] = createSignal<Stop>();
  const save = useApiMutation<{ id: string; body: AnswerTextFindingRequest }, TextFindingView>({
    mutationFn: ({ id, body }) => answerTextFinding(id, body),
    permission: "edition:import_text",
    onSuccess: () => props.onDone(),
  });

  /**
   * The API takes the last answer without a word. So the question is read once more: an answer
   * that somebody else gave meanwhile is shown first.
   */
  const isStillSo = async (seen: TextFindingView, at: number): Promise<boolean> => {
    const { version, among } = untrack(() => ({
      version: props.version,
      among: props.question.among,
    }));
    try {
      const now = await readAgain({
        version,
        asked: { ...among, at },
      });
      if (now?.finding.id !== seen.id) setStop("moved");
      else if (now.finding.answered_at !== seen.answered_at) setStop("meanwhile");
      else return true;
      props.onOld();
    } catch (error) {
      setStop({ error });
    }
    return false;
  };

  return (
    <Form
      record={finding()}
      save={save}
      codes={codes}
      check={(fields) => untrack(() => mistakes(fields, finding()))}
      // oxlint-disable-next-line solid/reactivity -- runs for a press, and reads nothing after the wait
      onSubmit={async (fields, record) => {
        setStop(undefined);
        const { at, body } = untrack(() => ({
          at: props.question.at,
          body: { ...answerOf(fields, record), reason: String(fields.get("reason") ?? "") },
        }));
        if (!(await isStillSo(record, at))) return false;
        return save.mutate({ id: record.id, body });
      }}
      class="grid gap-6"
    >
      <FormErrors />
      <Show when={finding().kind}>
        <Switch>
          <Match when={finding().kind === "reading"}>
            <Places finding={finding()} lang={props.lang} />
            <WholeAnswer />
          </Match>
          <Match when={finding().kind === "joined"}>
            <Joined texts={texts()} canSeparate={finding().details.answers.includes("separate")} />
          </Match>
          <Match when={finding().kind === "round_brackets"}>
            <RadioGroup
              name="answer"
              label={q("answer")}
              required
              options={(["added", "text"] as const).map((value) => ({
                value,
                label: q(`round.${value}.text`),
                hint: q(`round.${value}.hint`),
              }))}
            />
          </Match>
          <Match when={isYesKind(finding().kind) && (finding().kind as YesKind)}>
            {(kind) => <YesOrNo kind={kind()} version={props.version} />}
          </Match>
        </Switch>
      </Show>
      <Show when={!isYesKind(finding().kind)}>
        <p class="text-small text-ink-2">
          {q("notAnswered")}{" "}
          <AppLink href={`/texts/${props.version}`} inText>
            {q("goRefuse")}
          </AppLink>
        </p>
      </Show>
      <Field name="reason" label={q("reason")} hint={q("reasonHint")} maxlength={2000} required>
        {(control) => <TextArea {...control} dir="auto" />}
      </Field>
      <Show when={props.stopped}>
        {(why) => (
          <Note tone="danger" role="alert">
            {why()}
          </Note>
        )}
      </Show>
      <Show when={stop()}>
        {(why) => (
          <Note tone="danger" role="alert">
            <Switch>
              <Match when={why() === "meanwhile"}>{q("meanwhile")}</Match>
              <Match when={why() === "moved"}>{q("moved")}</Match>
              <Match when={(why() as { error?: unknown }).error}>
                {(error) => <ErrorNotice message={q("readBeforeFailed")} error={error()} />}
              </Match>
            </Switch>
          </Note>
        )}
      </Show>
      <FormActions>
        <Show when={props.onKeep}>
          {(keep) => <Button onClick={() => keep()()}>{q("keep")}</Button>}
        </Show>
        <Show when={!props.stopped}>
          <SubmitButton>{q("save")}</SubmitButton>
        </Show>
      </FormActions>
    </Form>
  );
}

/** The API speaks of the answer as a whole, and here it is one field for each place. */
function WholeAnswer(): JSX.Element {
  const form = useForm();
  createEffect(
    () => undefined,
    () => form.register({ name: "answer", label: q("answer"), required: false }),
  );
  return (
    <Show when={form.problem("answer")}>
      {(said) => (
        <Note tone="danger" role="alert">
          {q("doesNotFit")} <bdi>{said()}</bdi>
        </Note>
      )}
    </Show>
  );
}

/** "It is right as it stands", or no answer at all: what is wrong is refused and not saved. */
export function YesOrNo(props: { kind: YesKind; version: string }): JSX.Element {
  const [isWrong, setWrong] = createSignal(false);
  return (
    <>
      <RadioGroup
        name="answer"
        label={q("answer")}
        required
        options={[
          {
            value: "accept",
            label: q(`yes.${props.kind}.text`),
            hint: q(`yes.${props.kind}.hint`),
          },
          { value: "wrong", label: q("no"), hint: q("noHint") },
        ]}
        onChange={(value) => void setWrong(value === "wrong")}
      />
      <Show when={isWrong()}>
        <Note tone="attn" role="status">
          {q("noThen")}{" "}
          <AppLink href={`/texts/${props.version}`} inText>
            {q("goRefuse")}
          </AppLink>
        </Note>
      </Show>
    </>
  );
}

/** What can be said of a place, each with what a listener gets then. */
const placeOptions = (finding: TextFindingView, place: UnclearPlace) => {
  const notes = finding.details.texts?.[0]?.notes_raw ?? "";
  return place.choices.map((value) => {
    const isNote = place.in === "notes";
    if (isNote && (value === "note" || value === "text" || value === "as_it_is")) {
      const isFirst = Array.from(notes).slice(0, place.at).join("").trim() === "";
      const said = value === "text" && isFirst ? "first" : value;
      return { value, label: q(`inNotes.${said}.text`), hint: q(`inNotes.${said}.hint`) };
    }
    if (value === "note") {
      const leads = whereTo(place.sign, notes, finding.details.places ?? []);
      return { value, label: q("choices.note.text"), hint: q(`opens.${leads}`) };
    }
    const known = value as "text" | "added" | "label" | "as_it_is";
    const extent = known === "added" ? extentOf(finding, place) : undefined;
    return {
      value,
      label: q(`choices.${known}.text`),
      hint: [q(`choices.${known}.hint`), extent].filter(Boolean).join(" "),
    };
  });
};

/** One question for each place, by the letter that it has in the text, or the text in pieces. */
function Places(props: { finding: TextFindingView; lang: string }): JSX.Element {
  const [isByHand, setByHand] = createSignal(false);
  const [said, setSaid] = createSignal<Record<string, string>>({});
  const places = createMemo(() =>
    (props.finding.details.places ?? []).map((place, index) => ({ place, id: String(index) })),
  );
  const asked = createMemo(() =>
    places().filter(({ place }) => !isByHand() || place.in === "notes"),
  );
  return (
    <>
      <For each={asked()} keyed={(one) => one.id}>
        {(one) => (
          <div>
            <RadioGroup
              name={`place_${one().id}`}
              label={q("placeIs", {
                name: nameOfPlace(Number(one().id)),
                what: q(`why.${one().place.why}`),
              })}
              required
              options={placeOptions(props.finding, one().place)}
              onChange={(value) => void setSaid((now) => ({ ...now, [one().id]: value }))}
            />
            <Added
              finding={props.finding}
              lang={props.lang}
              of={(index) => String(index) === one().id && said()[one().id] === "added"}
            />
          </div>
        )}
      </For>
      <Show when={isByHand()}>
        <Pieces name="runs" text={props.finding.details.texts?.[0]?.raw ?? ""} lang={props.lang} />
      </Show>
      <div>
        <Button size="small" onClick={() => void setByHand((is) => !is)}>
          {isByHand() ? q("notByHand") : q("byHand")}
        </Button>
      </div>
    </>
  );
}

/** Whether Ayahs were joined, which of them, and whose text counts where a letter differs. */
function Joined(props: { texts: readonly ReceivedText[]; canSeparate: boolean }): JSX.Element {
  const [answer, setAnswer] = createSignal<string>();
  const [links, setLinks] = createSignal<Record<number, boolean>>({});
  const isPair = (): boolean => props.texts.length === 2;
  const name = (one: ReceivedText): string => ayahText(one.surah, one.ayah, one.ayah_to);
  const pairs = createMemo(() =>
    props.texts.slice(1).map((second, n) => ({ id: String(n), first: props.texts[n]!, second })),
  );
  /** The passages in which the texts are not the same: somebody says whose text counts. */
  const unlike = createMemo(() =>
    answer() !== "joined"
      ? []
      : passagesOf(
          props.texts,
          pairs().map((_, n) => isPair() || links()[n] === true),
          () => undefined,
        )
          .map((one) => ({
            id: String(one.ayah_from),
            texts: props.texts.filter(
              (text) => text.ayah >= one.ayah_from && text.ayah_to <= one.ayah_to,
            ),
          }))
          .filter((one) => !isSame(one.texts)),
  );
  return (
    <>
      <RadioGroup
        name="answer"
        label={q("answer")}
        required
        options={(props.canSeparate
          ? (["joined", "separate"] as const)
          : (["joined"] as const)
        ).map((value) => ({
          value,
          label: q(`joined.${value}.text`),
          hint: q(`joined.${value}.hint`),
        }))}
        onChange={setAnswer}
      />
      <Show when={answer() === "joined" && !isPair()}>
        <For each={pairs()} keyed={(one) => one.id}>
          {(pair) => (
            <RadioGroup
              name={`link_${pair().id}`}
              label={q("links", { first: name(pair().first), second: name(pair().second) })}
              required
              options={[
                { value: "yes", label: q("linkYes") },
                { value: "no", label: q("linkNo") },
              ]}
              onChange={(value) =>
                void setLinks((now) => ({ ...now, [Number(pair().id)]: value === "yes" }))
              }
            />
          )}
        </For>
      </Show>
      <For each={unlike()} keyed={(one) => one.id}>
        {(passage) => (
          <RadioGroup
            name={`text_of_${passage().id}`}
            label={q("whose", {
              ayahs: ayahText(
                passage().texts[0]!.surah,
                passage().texts[0]!.ayah,
                passage().texts.at(-1)!.ayah_to,
              ),
            })}
            hint={q("whoseHint")}
            required
            options={passage()
              .texts.filter((text) => !hasOnlySign(text))
              .map((text) => ({
                value: String(text.ayah),
                label: q("textOf", { ayah: name(text) }),
              }))}
          />
        )}
      </For>
    </>
  );
}

const linksOf = (fields: FormData, texts: readonly ReceivedText[]): boolean[] =>
  texts.length === 2 ? [true] : texts.slice(1).map((_, n) => fields.get(`link_${n}`) === "yes");

const passagesIn = (fields: FormData, texts: readonly ReceivedText[]) =>
  passagesOf(texts, linksOf(fields, texts), (from) => {
    const whose = fields.get(`text_of_${from}`);
    return whose === null ? undefined : Number(whose);
  });

function answerOf(
  fields: FormData,
  { kind, details }: TextFindingView,
): Omit<AnswerTextFindingRequest, "reason"> {
  if (kind !== "reading") {
    const answer = fields.get("answer") as AnswerTextFindingRequest["answer"];
    return answer === "joined"
      ? { answer, passages: passagesIn(fields, details.texts ?? []) }
      : { answer };
  }
  const runs = fields.get("runs");
  // The API wants them in the order of the places. By hand only those of the notes are left.
  const choices = (details.places ?? []).flatMap((place, n) =>
    runs !== null && place.in !== "notes" ? [] : [String(fields.get(`place_${n}`))],
  );
  return {
    answer: "read",
    choices,
    ...(runs === null ? {} : { runs: JSON.parse(String(runs)) as TextRun[] }),
  };
}

function mistakes(fields: FormData, finding: TextFindingView): Record<string, string | undefined> {
  const texts = finding.details.texts ?? [];
  return {
    reason: String(fields.get("reason") ?? "").trim() ? undefined : q("reasonNeeded"),
    answer:
      fields.get("answer") === "wrong"
        ? q("noNotSaved")
        : isLost(finding)
          ? q("cannotShow")
          : fields.get("answer") === "joined" && passagesIn(fields, texts).length === 0
            ? q("noLinks")
            : undefined,
  };
}
