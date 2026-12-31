import {
  ApiError,
  answerAlikeTextFindings,
  getEdition,
  listTextFindings,
  type AnswerAlikeRequest,
  type EditionView,
  type TextFindingView,
  type TextVersionView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { Note } from "@qp/ui/feedback";
import {
  Checkbox,
  Field,
  Form,
  FormActions,
  FormErrors,
  RadioGroup,
  SubmitButton,
  TextArea,
  type FormCodes,
} from "@qp/ui/form";
import { Button, latinDigits } from "@qp/ui/foundation";
import { showToast } from "@qp/ui/overlay";
import { useLocation, useNavigate, useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show, createMemo, createSignal, untrack } from "solid-js";

import { Loaded } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useApiMutation } from "~/lib/api-mutation";
import { useTextVersion } from "~/lib/catalog/texts";
import { format } from "~/lib/i18n";

import { Added } from "./Added";
import { YesOrNo } from "./AnswerForm";
import { Finding, isLost } from "./Finding";
import {
  askedIn,
  canGoTogether,
  isYesKind,
  patternText,
  placeText,
  q,
  type Group,
} from "./questions";

/** How many are looked at before all are answered. */
const EXAMPLES = 5;

type Choice = NonNullable<AnswerAlikeRequest["choice"]>;
const CHOICES: readonly Choice[] = ["text", "added", "note", "label"];
const TOGETHER: readonly string[] = ["reading", "markup", "characters"];

const codes: FormCodes = {
  findings_changed: q("changed"),
  answer_alone: q("notTogether"),
  answer_does_not_fit: q("noCommon"),
  read_differently: q("readDifferently"),
  wrong_state: q("wrongState"),
};

interface Alike extends Group {
  /** Of the form: another number of questions is another question. */
  id: string;
  open: number;
  examples: TextFindingView[];
}

/** What can be said of the places of all these: only what each of them allows, where it leaves a choice. */
export function commonChoices(findings: readonly TextFindingView[]): Choice[] {
  const asked = findings
    .flatMap((one) => one.details.places ?? [])
    .filter((place) => place.choices.length > 1);
  return CHOICES.filter((choice) => asked.every((place) => place.choices.includes(choice)));
}

/** What a choice means where these places are: a number in the notes begins a note, one in the text leads to it. */
function saidOf(
  value: Choice,
  findings: readonly TextFindingView[],
): { label: string; hint: string } {
  const places = findings.flatMap((one) => one.details.places ?? []);
  const inNotes =
    (value === "note" || value === "text") && places.some((one) => one.in === "notes")
      ? { label: q(`inNotes.${value}.text`), hint: q(`inNotes.${value}.hint`) }
      : undefined;
  const hasBracket = places.some(
    (one) => one.why === "open_bracket" || one.why === "closing_bracket",
  );
  // Only some of thousands are here, so what is said has to be true of the others too.
  const inText = {
    label: q(`choices.${value}.text`),
    hint:
      value === "note"
        ? q("opens.many")
        : [q(`choices.${value}.hint`), value === "added" && hasBracket && q("extent.many")]
            .filter(Boolean)
            .join(" "),
  };
  if (!inNotes) return inText;
  return places.every((one) => one.in === "notes")
    ? inNotes
    : {
        label: q("bothSaid", { text: inText.label, notes: inNotes.label }),
        hint: q("bothSaid", { text: inText.hint, notes: inNotes.hint }),
      };
}

/** So many places spread over a list, the first and the last among them. */
export const spread = (total: number, most: number): number[] => {
  const count = Math.min(total, most);
  return Array.from({ length: count }, (_, n) =>
    count === 1 ? 0 : Math.round((n * (total - 1)) / (count - 1)),
  );
};

/** One answer for many questions that are alike (S80), after some of them were looked at. */
export default function TogetherPage() {
  const params = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const version = useTextVersion(() => params.id);
  const edition = useApiQuery<EditionView>(() => {
    const id = version.data?.edition_id;
    return {
      queryKey: ["editions", id],
      queryFn: ({ signal }) => getEdition(id ?? "", { signal }),
      enabled: id !== undefined,
    };
  });
  const group = createMemo((): Group | undefined => {
    const { kind, pattern } = askedIn(location.search);
    const one = kind && { kind, pattern: pattern ?? "" };
    return one && canGoTogether(one) ? one : undefined;
  });
  const alike = useApiQuery<Alike>(() => {
    const { id } = params;
    // oxlint-disable-next-line solid/reactivity -- what is asked has to be what the key says
    const { kind, pattern }: Group = group() ?? { kind: "reading", pattern: "" };
    return {
      queryKey: ["text-versions", id, "alike", kind, pattern],
      queryFn: async ({ signal }) => {
        const ask = { kind, pattern, open: "true", limit: 1 } as const;
        const first = await listTextFindings(id, { ...ask, offset: 0 }, { signal });
        const others = await Promise.all(
          spread(first.total, EXAMPLES)
            .slice(1)
            .map((offset) => listTextFindings(id, { ...ask, offset }, { signal })),
        );
        const examples = [first, ...others].flatMap(({ items }) => items ?? []);
        return {
          id: `${id} ${kind} ${pattern} ${first.total}`,
          kind,
          pattern,
          open: first.total,
          examples,
        };
      },
      enabled: group() !== undefined,
    };
  });
  const list = (): string => `/texts/${params.id}/questions`;
  /** The form begins again with the questions of now, and this says why. */
  const [isOther, setOther] = createSignal(false);
  return (
    <Page title={q("together")} width="wide" back={{ href: list(), label: q("toList") }}>
      <Show when={group()} fallback={<Note tone="info">{q("notTogether")}</Note>}>
        <Loaded query={version}>
          {(of) => (
            <Show when={of().state === "checking"} fallback={<Note tone="info">{q("over")}</Note>}>
              <Loaded query={alike}>
                {(data) => (
                  <Show
                    when={data().open > 0}
                    fallback={<Note tone="success">{q("groupDone")}</Note>}
                  >
                    <Show when={isOther()}>
                      <Note tone="attn" role="alert" class="mb-4">
                        {q("changed")}
                      </Note>
                    </Show>
                    <Together
                      version={params.id}
                      alike={data()}
                      lang={edition.data?.language ?? "und"}
                      back={list()}
                      onOld={() => {
                        setOther(true);
                        void alike.refetch();
                      }}
                      onDone={(count) => {
                        showToast(q("togetherDone", { count: format.number(count) }));
                        navigate(list());
                      }}
                    />
                  </Show>
                )}
              </Loaded>
            </Show>
          )}
        </Loaded>
      </Show>
    </Page>
  );
}

function Together(props: {
  version: string;
  alike: Alike;
  lang: string;
  back: string;
  onDone: (count: number) => void;
  onOld: () => void;
}): JSX.Element {
  const isReading = (): boolean => props.alike.kind === "reading";
  const [said, setSaid] = createSignal<string>();
  const choices = createMemo(() => commonChoices(props.alike.examples));
  /** Without a place that leaves a choice there is nothing to choose, only to have seen. */
  const hasChoice = (): boolean =>
    props.alike.examples.some((one) =>
      (one.details.places ?? []).some((place) => place.choices.length > 1),
    );
  const cannot = (): string | undefined => {
    if (props.alike.examples.some(isLost)) return q("cannotShow");
    return isReading() && hasChoice() && choices().length === 0 ? q("noCommon") : undefined;
  };
  const save = useApiMutation<{ version: string; body: AnswerAlikeRequest }, TextVersionView>({
    mutationFn: ({ version, body }) => answerAlikeTextFindings(version, body),
    permission: "edition:import_text",
    onSuccess: (_, { body }) => props.onDone(body.count),
  });
  const countIn = (fields: FormData): number => {
    const typed = latinDigits(String(fields.get("count") ?? "")).replaceAll(/[\s,.]/g, "");
    return /^\d+$/.test(typed) ? Number(typed) : NaN;
  };
  return (
    <>
      <h2 class="text-heading">{q(`kinds.${props.alike.kind}`)}</h2>
      <p class="text-ink-2">
        <bdi>{patternText(props.alike)}</bdi>
      </p>
      <p class="mt-4 max-w-prose">
        {q("togetherIntro", { count: format.number(props.alike.open) })}
      </p>
      <Form
        record={props.alike}
        save={save}
        codes={codes}
        check={(fields) =>
          untrack(() => ({
            count: countIn(fields) === props.alike.open ? undefined : q("countWrong"),
            reason: String(fields.get("reason") ?? "").trim() ? undefined : q("reasonNeeded"),
            choice: cannot(),
            answer: fields.get("answer") === "wrong" ? q("noNotSaved") : undefined,
          }))
        }
        // oxlint-disable-next-line solid/reactivity -- runs for a press, and after the wait only says that the page is old
        onSubmit={async (fields, { kind, pattern }) => {
          if (!TOGETHER.includes(kind)) return false;
          const isSaved = await save.mutate({
            version: props.version,
            body: {
              kind: kind as AnswerAlikeRequest["kind"],
              pattern,
              count: countIn(fields),
              choice: (fields.get("choice") as Choice | null) ?? undefined,
              reason: String(fields.get("reason") ?? ""),
            },
          });
          const error = untrack(() => save.error);
          if (error instanceof ApiError && error.code === "findings_changed") props.onOld();
          return isSaved;
        }}
        class="mt-4 grid gap-6"
      >
        <FormErrors />
        <For each={props.alike.examples} keyed={(one) => one.id}>
          {(one) => (
            <div>
              <Finding finding={one()} lang={props.lang} />
              <Added finding={one()} lang={props.lang} of={() => said() === "added"} />
              <Checkbox
                name={`looked_${one().id}`}
                label={q("looked", { place: placeText(one()) })}
                required
              />
            </div>
          )}
        </For>
        <Show when={!cannot()} fallback={<Note tone="danger">{cannot()}</Note>}>
          <Show when={isReading() && hasChoice()}>
            <RadioGroup
              name="choice"
              label={q("whatAll")}
              hint={q("whatAllHint")}
              required
              onChange={setSaid}
              options={choices().map((value) => ({
                value,
                ...saidOf(value, props.alike.examples),
              }))}
            />
          </Show>
          <Show when={isYesKind(props.alike.kind) && props.alike.kind}>
            {(kind) => <YesOrNo kind={kind()} version={props.version} />}
          </Show>
          <Field
            name="count"
            label={q("countLabel")}
            hint={q("countHint", { count: format.number(props.alike.open) })}
            inputmode="numeric"
            required
          />
          <Field name="reason" label={q("reason")} hint={q("reasonHint")} maxlength={2000} required>
            {(control) => <TextArea {...control} dir="auto" />}
          </Field>
          <FormActions>
            <Button href={props.back}>{q("cancel")}</Button>
            <SubmitButton>{q("togetherSave")}</SubmitButton>
          </FormActions>
        </Show>
      </Form>
    </>
  );
}
