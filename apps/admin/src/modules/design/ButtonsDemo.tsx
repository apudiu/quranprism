// Every button there is, by the name it has in the code.
import { createTranslator } from "@qp/ui";
import { Stepper } from "@qp/ui/calendar";
import { Field, Form, FormActions, SaveBar, SubmitButton, newRecord } from "@qp/ui/form";
import {
  Button,
  IconButton,
  Section,
  ThemeSwitch,
  buttonClass,
  type ButtonVariant,
  type Icon,
} from "@qp/ui/foundation";
import { ArrowLeft, Download, Ellipsis, Play, Plus, Trash2, Upload, X } from "@qp/ui/icons";
import { Menu } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { For, Show, createSignal } from "solid-js";

import { demoPart } from "~/lib/paths";

import { Sample, idle } from "./Sample";
import { SURAHS, words } from "./words.en";

const w = createTranslator(words);
const HERE = demoPart("buttons");
const KINDS: ButtonVariant[] = ["primary", "secondary", "quiet", "danger"];
const ICONS: Record<ButtonVariant, Icon> = {
  primary: Plus,
  secondary: Download,
  quiet: Plus,
  danger: Trash2,
};
/** The colours that Button has under the mouse and pressed, to be seen side by side without a mouse. */
const HELD: Record<ButtonVariant, { hover: string; pressed: string }> = {
  primary: { hover: "bg-brand-hover!", pressed: "bg-brand-press!" },
  secondary: { hover: "bg-sunken!", pressed: "bg-press!" },
  quiet: { hover: "bg-brand-soft!", pressed: "bg-brand-soft-press!" },
  danger: { hover: "bg-danger-hover!", pressed: "bg-danger-press!" },
};
const FOCUS = "outline-2 outline-offset-2 outline-ink";
/** The record of the form with a save bar, and that of the form with a last line. */
const RECORD = { id: "reciter" };
const NEW = newRecord("buttons");

type State = "normal" | "icon" | "small" | "link" | "hover" | "pressed" | "focus" | "off" | "busy";
const STATES: State[] = [
  "normal",
  "icon",
  "small",
  "link",
  "hover",
  "pressed",
  "focus",
  "off",
  "busy",
];

/** What something is called and what it is for, and beside it the thing itself. */
function Row(props: { name: string; text: string; children: JSX.Element }): JSX.Element {
  return (
    <li class="grid gap-x-6 gap-y-3 border-b border-line py-4 md:grid-cols-[13rem_minmax(0,1fr)]">
      <div>
        <p class="font-semibold">{props.name}</p>
        <p class="text-small text-ink-2">{props.text}</p>
      </div>
      <div class="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-6">{props.children}</div>
    </li>
  );
}

/** One button with the name to refer to it by: "Primary, small". */
function InState(props: { kind: ButtonVariant; state: State }): JSX.Element {
  const look = (): string | undefined =>
    props.state === "hover" || props.state === "pressed"
      ? HELD[props.kind][props.state]
      : props.state === "focus"
        ? FOCUS
        : undefined;
  return (
    <div>
      <p class="mb-2 text-micro">
        <span class="rounded-cell bg-sunken px-1.5 py-0.5">
          {w(`button.${props.kind}`)}, {w(`button.${props.state}`)}
        </span>
      </p>
      <Show
        when={props.state === "link"}
        fallback={
          <Button
            variant={props.kind}
            size={props.state === "small" ? "small" : undefined}
            icon={props.state === "icon" ? ICONS[props.kind] : undefined}
            disabled={props.state === "off"}
            busy={props.state === "busy"}
            class={look()}
          >
            {w(`button.words.${props.kind}`)}
          </Button>
        }
      >
        <Button variant={props.kind} href={HERE}>
          {w(`button.words.${props.kind}`)}
        </Button>
      </Show>
    </div>
  );
}

export const Kinds = (): JSX.Element => (
  <Section title={w("kinds")}>
    <ul class="border-t border-line">
      <For each={KINDS}>
        {(kind) => (
          <Row name={w(`button.${kind}`)} text={w(`button.${kind}For`)}>
            <For each={STATES}>{(state) => <InState kind={kind} state={state} />}</For>
          </Row>
        )}
      </For>
      <Row name={w("button.large")} text={w("button.largeFor")}>
        <Sample of="largeButton" class="max-md:w-full">
          <Button variant="primary" size="large" icon={Play} class="w-full md:w-auto">
            {w("button.listen")}
          </Button>
        </Sample>
        <Sample of="largeButtonBusy" class="max-md:w-full">
          <Button variant="primary" size="large" class="w-full md:w-auto" busy>
            {w("button.listen")}
          </Button>
        </Sample>
        <Sample of="largeButtonOff" class="max-md:w-full">
          <Button variant="primary" size="large" class="w-full md:w-auto" disabled>
            {w("button.listen")}
          </Button>
        </Sample>
      </Row>
    </ul>
  </Section>
);

function Steps(): JSX.Element {
  const [at, setAt] = createSignal(1);
  return (
    <Stepper
      text={SURAHS[at()] ?? ""}
      previous={w("button.previous")}
      next={w("button.next")}
      isFirst={at() === 0}
      isLast={at() === 3}
      onPrevious={() => setAt((now) => now - 1)}
      onNext={() => setAt((now) => now + 1)}
    />
  );
}

export const WithoutWords = (): JSX.Element => (
  <Section title={w("iconsAndMenus")}>
    <ul class="border-t border-line">
      <Row name={w("button.alone")} text={w("button.aloneFor")}>
        <Sample of="iconButton">
          <div class="flex gap-2">
            <IconButton icon={Play} label={w("button.play")} />
            <IconButton icon={X} label={w("close")} />
          </div>
        </Sample>
        <Sample of="iconButtonOff">
          <IconButton icon={X} label={w("button.off")} disabled />
        </Sample>
        <Sample of="iconButtonBusy">
          <IconButton icon={X} label={w("button.busy")} busy />
        </Sample>
      </Row>
      <Row name={w("button.steps")} text={w("button.stepsFor")}>
        <Sample of="stepper" class="w-64">
          <Steps />
        </Sample>
      </Row>
      <Row name={w("button.theme")} text={w("button.themeFor")}>
        <Sample of="themeSwitch">
          <ThemeSwitch />
        </Sample>
        <Sample of="themeRow" class="w-64">
          <ThemeSwitch row />
        </Sample>
      </Row>
      <Row name={w("button.menu")} text={w("button.menuFor")}>
        <Sample of="menuButton">
          <Menu label={w("actions")} items={[{ label: w("edit") }, { label: w("history") }]} />
        </Sample>
        <Sample of="menuDots">
          <Menu
            label={w("history")}
            icon={Ellipsis}
            iconOnly
            items={[{ label: w("edit") }, { label: w("remove"), danger: true }]}
          />
        </Sample>
      </Row>
      <Row name={w("button.text")} text={w("button.textFor")}>
        <Sample of="textLink">
          <p>
            {w("button.sentence")}{" "}
            {/* By hand: AppLink leaves a link out that leads to no page of the app. */}
            <a
              href={HERE}
              class="touch-target font-semibold text-brand underline underline-offset-2"
            >
              {w("openList")}
            </a>
          </p>
        </Sample>
        <Sample of="wayBack">
          <a
            href={HERE}
            class="touch-target inline-flex items-center gap-1 text-small text-ink-2 hover:text-ink hover:underline"
          >
            <ArrowLeft class="size-4 rtl:-scale-x-100" />
            {w("surahs")}
          </a>
        </Sample>
      </Row>
    </ul>
  </Section>
);

export const Places = (): JSX.Element => (
  <Section title={w("places")}>
    <ul class="border-t border-line">
      <Row name={w("button.end")} text={w("button.endFor")}>
        <Sample of="formEnd" class="w-full">
          <Form record={NEW} save={idle} onSubmit={() => true} class="grid w-full gap-4">
            <Field name="name" label={w("fullName")} />
            <FormActions>
              <Button>{w("cancel")}</Button>
              <SubmitButton>{w("button.words.primary")}</SubmitButton>
            </FormActions>
          </Form>
        </Sample>
      </Row>
      <Row name={w("button.change")} text={w("button.changeFor")}>
        <Sample of="saveBarButtons" class="w-full">
          <Form record={RECORD} save={idle} onSubmit={() => true} class="grid w-full">
            <Field name="name" label={w("fullName")} defaultValue={w("yusuf")} />
            <SaveBar />
          </Form>
        </Sample>
      </Row>
      <Row name={w("button.file")} text={w("button.fileFor")}>
        <Sample of="fileButton">
          <label
            class={[
              buttonClass(),
              "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink",
            ]}
          >
            <Upload />
            <span>{w("button.choose")}</span>
            <input type="file" autocomplete="off" class="sr-only" />
          </label>
        </Sample>
      </Row>
      <Row name={w("button.question")} text={w("button.questionFor")}>
        <Sample of="question">
          <div class="flex flex-wrap gap-2">
            <Button variant="primary">{w("button.accept")}</Button>
            <Button>{w("button.refuse")}</Button>
          </div>
        </Sample>
      </Row>
      <Row name={w("button.heading")} text={w("button.headingFor")}>
        <Sample of="headingButton" class="w-full">
          <div class="[&>section]:mt-0">
            <Section title={w("surah")} action={<Button size="small">{w("history")}</Button>}>
              <p class="text-ink-2">{w("surahMeta")}</p>
            </Section>
          </div>
        </Sample>
      </Row>
    </ul>
  </Section>
);
