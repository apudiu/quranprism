// What is said to people.
import { ApiError } from "@qp/api-client";
import { createTranslator } from "@qp/ui";
import { BulkResult, type BulkItem } from "@qp/ui/data";
import {
  Banner,
  EmptyState,
  ErrorState,
  NoAccess,
  Note,
  NotFound,
  NotReady,
  Skeleton,
  SkeletonLines,
  StatusMark,
  type BannerMessage,
  type StepStatus,
} from "@qp/ui/feedback";
import { Field, Form, FormActions, FormErrors, SubmitButton, newRecord } from "@qp/ui/form";
import { Button, Section } from "@qp/ui/foundation";
import { Lock, Plus } from "@qp/ui/icons";
import { showToast, showWait } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, createSignal, onCleanup } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { demoPart } from "~/lib/paths";

import { Sample, idle, nothing } from "./Sample";
import { words } from "./words.en";

const w = createTranslator(words);
const HERE = demoPart("messages");
const failure = new ApiError(500, {});
const taken = new ApiError(409, { code: "short_name_taken" });

const BANNERS: Record<"info" | "attn" | "danger", BannerMessage> = {
  info: { tone: "info", icon: Lock, text: w("bannerInfo") },
  attn: {
    tone: "attn",
    text: w("bannerAttn"),
    action: () => (
      <Button size="small" href={HERE}>
        {w("bannerDo")}
      </Button>
    ),
  },
  danger: { tone: "danger", text: w("bannerDanger") },
};

export const Notes = (): JSX.Element => (
  <Section title={w("notes")}>
    <div class="grid gap-4">
      <Sample of="noteInfo">
        <Note tone="info">{w("noteInfo")}</Note>
      </Sample>
      <Sample of="noteSuccess">
        <Note tone="success">{w("noteSuccess")}</Note>
      </Sample>
      <Sample of="noteAttn">
        <Note tone="attn">{w("noteAttn")}</Note>
      </Sample>
      <Sample of="noteDanger">
        <Note tone="danger">{w("noteDanger")}</Note>
      </Sample>
      <Sample of="noteButton">
        <Note tone="attn">
          <p>{w("noteAttn")}</p>
          <Button size="small" class="mt-3">
            {w("noteDo")}
          </Button>
        </Note>
      </Sample>
      <Sample of="noteLink">
        <Note tone="info">
          {w("noteAttn")}{" "}
          <a href={HERE} class="touch-target font-semibold text-brand underline underline-offset-2">
            {w("noteSee")}
          </a>
        </Note>
      </Sample>
      <Sample of="noteLong">
        <Note tone="danger">
          <p class="font-semibold">{w("noteDanger")}</p>
          <p class="mt-1">{w("noteLong")}</p>
        </Note>
      </Sample>
    </div>
  </Section>
);

export const Banners = (): JSX.Element => (
  <Section title={w("banners")}>
    <p class="mb-4 max-w-prose text-ink-2">{w("bannersFor")}</p>
    <div class="grid gap-4">
      <Sample of="bannerInfo">
        <Banner messages={[BANNERS.info]} />
      </Sample>
      <Sample of="bannerAttn">
        <Banner messages={[BANNERS.attn]} />
      </Sample>
      <Sample of="bannerDanger">
        <Banner messages={[BANNERS.danger]} />
      </Sample>
      <Sample of="bannerFirst">
        <Banner messages={[BANNERS.info, BANNERS.danger, BANNERS.attn]} />
      </Sample>
    </div>
  </Section>
);

export const Toasts = (): JSX.Element => (
  <Section title={w("toasts")}>
    <div class="flex flex-wrap gap-6">
      <Sample of="toast">
        <Button onClick={() => showToast(w("toast"))}>{w("openToast")}</Button>
      </Sample>
      <Sample of="toastWait">
        <Button onClick={() => setTimeout(showWait(w("toastWait")), 4000)}>{w("openWait")}</Button>
      </Sample>
    </div>
  </Section>
);

const STATES: readonly StepStatus[] = ["pending", "running", "done", "failed", "cancelled"];
const STEPS = ["read", "check", "write", "tell"] as const;

export function Steps(): JSX.Element {
  const [at, setAt] = createSignal<number>(STEPS.length);
  let timer: ReturnType<typeof setInterval> | undefined;
  onCleanup(() => clearInterval(timer));
  const play = (): void => {
    clearInterval(timer);
    setAt(0);
    timer = setInterval(() => {
      setAt((now) => {
        if (now >= STEPS.length - 1) clearInterval(timer);
        return now + 1;
      });
    }, 1400);
  };
  const stateOf = (i: number): StepStatus =>
    i < at() ? "done" : i === at() ? "running" : "pending";
  return (
    <Section title={w("steps")}>
      <div class="grid gap-6 md:grid-cols-2">
        <Sample of="statusMark">
          <ul class="grid gap-2">
            <For each={STATES}>
              {(state) => (
                <li>
                  <StatusMark status={state} label={w(`mark.${state}`)} said="" />
                </li>
              )}
            </For>
            <li>
              <StatusMark status="running" progress={0.6} label={w("mark.half")} said="" />
            </li>
          </ul>
        </Sample>
        <Sample of="statusMarkSteps">
          <ul class="mb-4 grid gap-2">
            <For each={STEPS}>
              {(step, i) => (
                <li>
                  <StatusMark
                    status={stateOf(i())}
                    label={w(`mark.${step}`)}
                    said={w(`mark.${stateOf(i())}`)}
                  />
                </li>
              )}
            </For>
          </ul>
          <Button size="small" onClick={play}>
            {w("mark.again")}
          </Button>
        </Sample>
      </div>
    </Section>
  );
}

const REFUSED: BulkItem[] = [
  { id: "1", label: w("surah"), status: "refused", text: w("incomplete") },
  { id: "2", label: w("yusuf"), status: "unknown" },
  { id: "3", label: w("longName"), status: "done" },
];
const WRONG = newRecord("wrong");
const EMPTY = newRecord("empty");

export function Wrong(): JSX.Element {
  const [many, setMany] = createSignal<readonly BulkItem[]>();
  // It takes the focus when it comes, so not before somebody asked for it.
  const [refusal, setRefusal] = createSignal<unknown>();
  return (
    <Section title={w("wrong")}>
      <div class="grid gap-6">
        <Sample of="errorNotice">
          <Button>{w("publish")}</Button>
          <div class="mt-2">
            <ErrorNotice message={w("notPublished")} error={failure} onRetry={nothing} />
          </div>
        </Sample>
        <Sample of="fieldProblem">
          <p class="mb-3 text-small text-ink-2">{w("sendTaken")}</p>
          <Form
            record={WRONG}
            save={{ ...idle, error: refusal() }}
            codes={{ short_name_taken: { field: "short_name", text: w("taken") } }}
            onSubmit={() => {
              setRefusal(taken);
              return false;
            }}
            class="form-short"
          >
            <Field
              name="short_name"
              label={w("shortName")}
              hint={w("shortNameHint")}
              defaultValue="yusuf-karim"
            />
            <FormActions>
              <SubmitButton>{w("button.words.primary")}</SubmitButton>
            </FormActions>
          </Form>
        </Sample>
        <Sample of="formProblems">
          <p class="mb-3 text-small text-ink-2">{w("sendEmpty")}</p>
          <Form record={EMPTY} save={idle} onSubmit={() => true} class="form-short">
            <FormErrors />
            <Field name="name" label={w("fullName")} required />
            <Field name="email" label={w("email")} type="email" required />
            <FormActions>
              <SubmitButton>{w("button.words.primary")}</SubmitButton>
            </FormActions>
          </Form>
        </Sample>
        <Sample of="bulkShort">
          {/* It takes the focus when it comes, as after a press on "Publish". */}
          <Button class="mb-3" onClick={() => setMany(REFUSED)}>
            {w("publishThree")}
          </Button>
          <BulkResult items={many()} onClose={() => setMany(undefined)} onRetry={nothing} />
        </Sample>
        <Sample of="stale">
          <ErrorState error={failure} stale onRetry={nothing} />
          <p class="mt-3 text-ink-2">{w("staleText")}</p>
        </Sample>
      </div>
    </Section>
  );
}

export const Nothing = (): JSX.Element => (
  <Section title={w("states")}>
    <div class="grid gap-6">
      <Sample of="skeleton">
        <SkeletonLines count={3} />
      </Sample>
      <Sample of="skeletonPiece">
        <Skeleton class="w-40" />
      </Sample>
      <Sample of="emptyFirst">
        <EmptyState
          text={w("empty")}
          action={
            <Button variant="primary" icon={Plus}>
              {w("addRecording")}
            </Button>
          }
        />
      </Sample>
      <Sample of="emptyFilter">
        <EmptyState text={w("noMatch")} action={<Button size="small">{w("clear")}</Button>} />
      </Sample>
      <Sample of="errorState">
        <ErrorState error={failure} onRetry={nothing} />
      </Sample>
      <Sample of="noAccess">
        <NoAccess text={w("noAccess")} />
      </Sample>
      <Sample of="notReady">
        <NotReady text={w("notReady")} />
      </Sample>
      <Sample of="notFound">
        <NotFound
          text={w("notFound")}
          action={<Button href={demoPart("messages")}>{w("openList")}</Button>}
        />
      </Sample>
    </div>
  </Section>
);
