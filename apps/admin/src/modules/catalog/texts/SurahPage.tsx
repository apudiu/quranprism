import {
  compareSurahOfText,
  getEdition,
  type CompareSurahRequest,
  type EditionView,
  type TextVersionView,
} from "@qp/api-client";
import { useApiQuery } from "@qp/app/api-query";
import { Note, NotFound, NotReady } from "@qp/ui/feedback";
import {
  Checkbox,
  Field,
  Form,
  FormActions,
  FormErrors,
  RadioGroup,
  SubmitButton,
} from "@qp/ui/form";
import { Badge, Button, DateText, Section } from "@qp/ui/foundation";
import { Confirm, showToast } from "@qp/ui/overlay";
import { useNavigate, useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Match, Show, Switch, createMemo, createSignal, onCleanup, untrack } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Loaded } from "~/components/Loaded";
import { Page } from "~/components/Page";
import { useMay, useMe } from "~/lib/account";
import { useApiMutation } from "~/lib/api-mutation";
import {
  ayahText,
  isMade,
  useSegments,
  useSurahs,
  useTextVersion,
  type Segment,
} from "~/lib/catalog/texts";
import { format } from "~/lib/i18n";

import { Arabic, AyahHead } from "./Ayahs";
import { Raw } from "./Raw";
import {
  canCompare,
  lastWith,
  nextToCompare,
  s,
  toCompare,
  useSurahsNow,
  useSurahsOfText,
  type SurahRow,
} from "./surahs";

/** One Surah beside the publisher's own page or book (S81). */
export default function SurahPage() {
  const params = useParams<{ id: string; surah: string }>();
  const navigate = useNavigate();
  const may = useMay();
  const me = useMe();
  const version = useTextVersion(() => params.id);
  const isThere = (): boolean => version.data !== undefined && isMade(version.data);
  const edition = useApiQuery<EditionView>(() => {
    const id = version.data?.edition_id;
    return {
      queryKey: ["editions", id],
      queryFn: ({ signal }) => getEdition(id ?? "", { signal }),
      enabled: id !== undefined,
    };
  });
  const surahs = useSurahsOfText(() => params.id, isThere);
  const names = useSurahs();
  const number = (): number => Number(params.surah);
  const one = createMemo(() => surahs.data?.find(({ surah }) => surah === number()));
  const name = (surah: number): string =>
    s("heading", {
      number: format.number(surah),
      name: names.data?.find((it) => it.number === surah)?.name ?? "",
    });
  const list = (): string => `/texts/${params.id}/surahs`;
  const mayCompare = (): boolean =>
    version.data !== undefined && canCompare(version.data) && may("edition:import_text");

  const goOn = (done: SurahRow, verdict: CompareSurahRequest["verdict"]): void => {
    const { id, all } = untrack(() => ({ id: params.id, all: surahs.data ?? [] }));
    if (verdict === "not_same") {
      showToast(s("ended"));
      navigate(`/texts/${id}`);
      return;
    }
    const next = nextToCompare(
      all.filter((it) => it.surah !== done.surah),
      done.surah,
    );
    navigate(next ? `/texts/${id}/surahs/${next.surah}` : `/texts/${id}/surahs`);
  };

  return (
    <Page
      title={s("one")}
      heading={one() ? name(number()) : undefined}
      width="wide"
      back={{ href: list(), label: s("toList") }}
    >
      <Loaded query={version} back={<Button href="/texts">{s("toText")}</Button>}>
        {(data) => (
          <Show when={isMade(data())} fallback={<NotReady text={s("notYet")} />}>
            <Loaded query={surahs}>
              {(all) => (
                <For
                  each={one() ? [one()!] : []}
                  keyed={(it) => it.id}
                  fallback={
                    <NotFound
                      text={s("none")}
                      action={<Button href={list()}>{s("toList")}</Button>}
                    />
                  }
                >
                  {(it) => (
                    <Comparing
                      version={data()}
                      one={it()}
                      last={lastWith(all(), me.data?.id)}
                      lang={edition.data?.language ?? "und"}
                      mayCompare={mayCompare()}
                      onDone={goOn}
                      onOld={() => surahs.refetch()}
                    />
                  )}
                </For>
              )}
            </Loaded>
          </Show>
        )}
      </Loaded>
    </Page>
  );
}

function Comparing(props: {
  version: TextVersionView;
  one: SurahRow;
  last: string | undefined;
  lang: string;
  mayCompare: boolean;
  onDone: (done: SurahRow, verdict: CompareSurahRequest["verdict"]) => void;
  onOld: () => void;
}): JSX.Element {
  const text = useSegments(
    () => props.version.id,
    () => props.one.surah,
  );
  const [isAgain, setAgain] = createSignal(false);
  const beside = (by: number): string | undefined => {
    const surah = props.one.surah + by;
    return surah >= 1 && surah <= 114 ? `/texts/${props.version.id}/surahs/${surah}` : undefined;
  };
  const isAsked = createMemo<boolean>(
    (was) => (props.mayCompare || was === true) && (props.one.verdict === null || isAgain()),
  );
  /** What was typed stays, also when nothing can be saved any more. */
  const stopped = (): string | undefined =>
    props.mayCompare ? undefined : canCompare(props.version) ? s("rightGone") : s("overMeanwhile");
  return (
    <>
      <nav aria-label={s("surah")} class="flex flex-wrap gap-2">
        <Show when={beside(-1)}>
          {(href) => (
            <Button size="small" href={href()}>
              {s("previous")}
            </Button>
          )}
        </Show>
        <Show when={beside(1)}>
          {(href) => (
            <Button size="small" href={href()}>
              {s("following")}
            </Button>
          )}
        </Show>
      </nav>
      <p class="mt-4">
        {s("counts", {
          letters: format.number(props.one.letters),
          expected: format.number(props.one.expected_letters),
        })}
      </p>
      <Show when={props.one.stands_out}>
        <Note tone="attn" class="mt-2">
          {s("standsOutLong")}
        </Note>
      </Show>
      <Show when={props.version.has_mapping}>
        <Note tone="info" class="mt-2">
          {s("mapping")}
        </Note>
      </Show>
      <Show when={props.one.verdict !== null}>
        <Result one={props.one}>
          <Show when={props.mayCompare && !isAgain()}>
            <Button onClick={() => void setAgain(true)}>{s("again")}</Button>
          </Show>
        </Result>
      </Show>
      <Loaded query={text}>
        {(data) => (
          <>
            <Show
              when={isAsked()}
              fallback={
                <For each={toCompare(props.one, data().items)} keyed={(it) => it.id}>
                  {(it) => (
                    <SideBySide
                      segment={it().segment}
                      surah={props.one.surah}
                      ayah={it().ayah}
                      lang={props.lang}
                      isOdd={it().isOdd}
                    />
                  )}
                </For>
              }
            >
              <CompareForm {...props} segments={data().items} stopped={stopped()} />
            </Show>
            <Whole items={data().items} lang={props.lang} />
          </>
        )}
      </Loaded>
    </>
  );
}

function Result(props: { one: SurahRow; children: JSX.Element }): JSX.Element {
  const isSame = (): boolean => props.one.verdict === "same";
  return (
    <Note tone={isSame() ? "success" : "danger"} class="mt-4" wide>
      <p class="font-semibold">{s("was", { verdict: isSame() ? s("same") : s("notSame") })}</p>
      <Show when={props.one.same_as}>
        <p>{s("sameAs")}</p>
      </Show>
      <Show when={props.one.compared_with}>
        {(what) => (
          <p>
            <bdi>{s("wasWith", { what: what() })}</bdi>
          </p>
        )}
      </Show>
      <p class="text-small text-ink-2">
        <DateText value={props.one.compared_at} />{" "}
        <Show when={props.one.compared_by_name}>
          {(name) => <bdi>{s("by", { name: name() })}</bdi>}
        </Show>
      </p>
      <div class="mt-2 empty:hidden">{props.children}</div>
    </Note>
  );
}

/** The Arabic and the text of a passage beside each other, both large. */
function SideBySide(props: {
  segment: Segment | undefined;
  surah: number;
  ayah: number;
  lang: string;
  isOdd?: boolean;
}): JSX.Element {
  const from = (): number => props.segment?.ayah_from ?? props.ayah;
  const to = (): number => props.segment?.ayah_to ?? props.ayah;
  return (
    <div class="mt-4 border-t border-line pt-4" data-ayah={ayahText(props.surah, from())}>
      <div class="flex flex-wrap items-center gap-2">
        <AyahHead surah={props.surah} from={from()} to={to()} />
        <Show when={props.isOdd}>
          <Badge tone="attn">{s("oddAyah")}</Badge>
        </Show>
      </div>
      <div class="grid gap-x-12 gap-y-2 md:grid-cols-2">
        <div class="min-w-0 md:order-2">
          <Arabic surah={props.surah} from={from()} to={to()} />
        </div>
        <div class="min-w-0">
          <Show when={props.segment} fallback={<Note tone="danger">{s("lost")}</Note>}>
            {(segment) => (
              <>
                <Raw text={segment().raw} lang={props.lang} />
                <Show when={segment().notes_raw}>
                  {(notes) => (
                    <>
                      <p class="mt-4 text-small text-ink-2">{s("notes")}</p>
                      <Raw text={notes()} lang={props.lang} />
                    </>
                  )}
                </Show>
              </>
            )}
          </Show>
        </div>
      </div>
    </div>
  );
}

type Stop = "meanwhile" | { error: unknown };

function CompareForm(props: {
  version: TextVersionView;
  one: SurahRow;
  last: string | undefined;
  lang: string;
  segments: readonly Segment[];
  stopped: string | undefined;
  onDone: (done: SurahRow, verdict: CompareSurahRequest["verdict"]) => void;
  onOld: () => void;
}): JSX.Element {
  const [stop, setStop] = createSignal<Stop>();
  const [isEnding, setEnding] = createSignal(false);
  const readAgain = useSurahsNow();
  const save = useApiMutation<{ one: SurahRow; body: CompareSurahRequest }, TextVersionView>({
    mutationFn: ({ one, body }) => compareSurahOfText(one.version, one.surah, body),
    permission: "edition:import_text",
    onSuccess: (_, { one, body }) => props.onDone(one, body.verdict),
  });
  const parts = createMemo(() => toCompare(props.one, props.segments));

  let answer: ((is: boolean) => void) | undefined;
  const reply = (is: boolean): void => {
    setEnding(false);
    answer?.(is);
    answer = undefined;
  };
  onCleanup(() => answer?.(false));
  /** What ends the text for good is asked about once more. */
  const isSure = (): Promise<boolean> => {
    setEnding(true);
    return new Promise((resolve) => (answer = resolve));
  };
  const isStillSo = async (seen: SurahRow): Promise<boolean> => {
    try {
      const now = (await readAgain(seen.version)).find((one) => one.id === seen.id);
      if (now?.compared_at === seen.compared_at) return true;
      setStop("meanwhile");
      untrack(() => props.onOld());
    } catch (error) {
      setStop({ error });
    }
    return false;
  };

  let withBox: HTMLDivElement | undefined;
  const takeLast = (last: string): void => {
    const input = withBox?.querySelector("input");
    if (!input) return;
    input.value = last;
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    input.focus();
  };

  return (
    <>
      <p class="mt-4 max-w-prose text-ink-2">{s("how")}</p>
      <Form
        record={props.one}
        save={save}
        codes={{ wrong_state: s("wrongState") }}
        // oxlint-disable-next-line solid/reactivity -- runs for a press, and reads nothing after the wait
        onSubmit={async (fields, record) => {
          setStop(undefined);
          const body: CompareSurahRequest = {
            verdict: fields.get("verdict") === "same" ? "same" : "not_same",
            compared_with: String(fields.get("compared_with") ?? ""),
          };
          if (body.verdict === "not_same" && !(await isSure())) return false;
          if (!(await isStillSo(record))) return false;
          return save.mutate({ one: record, body });
        }}
        class="grid gap-4"
      >
        <FormErrors />
        <For each={parts()} keyed={(it) => it.id}>
          {(it) => (
            <div>
              <SideBySide
                segment={it().segment}
                surah={props.one.surah}
                ayah={it().ayah}
                lang={props.lang}
                isOdd={it().isOdd}
              />
              <Checkbox
                name={`looked_${it().ayah}`}
                label={s("looked", {
                  ayah: ayahText(
                    props.one.surah,
                    it().segment?.ayah_from ?? it().ayah,
                    it().segment?.ayah_to ?? it().ayah,
                  ),
                })}
                required
                class="mt-2"
              />
            </div>
          )}
        </For>
        <div class="form-long">
          <div
            ref={(el) => {
              withBox = el;
            }}
          >
            <Field
              name="compared_with"
              label={s("with")}
              hint={s("withHint")}
              dir="auto"
              maxlength={500}
              required
            />
            <Show when={props.last}>
              {(last) => (
                <div class="mt-2">
                  <Button size="small" onClick={() => takeLast(last())}>
                    {s("takeLast", { last: last() })}
                  </Button>
                </div>
              )}
            </Show>
          </div>
          <RadioGroup
            name="verdict"
            label={s("verdict")}
            required
            options={[
              { value: "same", label: s("yes"), hint: s("yesHint") },
              { value: "not_same", label: s("no"), hint: s("noHint") },
            ]}
          />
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
                  <Match when={why() === "meanwhile"}>{s("meanwhile")}</Match>
                  <Match when={(why() as { error?: unknown }).error}>
                    {(error) => <ErrorNotice message={s("readBeforeFailed")} error={error()} />}
                  </Match>
                </Switch>
              </Note>
            )}
          </Show>
          <FormActions>
            <Show when={!props.stopped}>
              <SubmitButton>{s("save")}</SubmitButton>
            </Show>
          </FormActions>
        </div>
      </Form>
      <Confirm
        open={isEnding()}
        onOpenChange={(is) => {
          if (!is) reply(false);
        }}
        title={s("endTitle")}
        text={s("endText")}
        action={s("end")}
        danger
        onConfirm={() => reply(true)}
      />
    </>
  );
}

/** Hundreds of Ayahs are made only when somebody wants to see them. */
function Whole(props: { items: readonly Segment[]; lang: string }): JSX.Element {
  const [isShown, setShown] = createSignal(false);
  return (
    <Section
      title={s("whole")}
      action={
        <Button
          size="small"
          onClick={() => void setShown((is) => !is)}
          aria-expanded={isShown() ? "true" : "false"}
        >
          {isShown() ? s("hide") : s("show")}
        </Button>
      }
    >
      <Show when={isShown()}>
        <For each={props.items} keyed={(it) => it.id}>
          {(it) => (
            <SideBySide segment={it()} surah={it().surah} ayah={it().ayah_from} lang={props.lang} />
          )}
        </For>
      </Show>
    </Section>
  );
}
