import type { JSX } from "@solidjs/web";
import { Show, createMemo, createSignal } from "solid-js";

import { Button } from "../../foundation/Button";
import { CircleAlert } from "../../icons";
import { useText } from "../../provider";
import type { UiText } from "../../text";
import { useForm } from "./context";

const BORDER =
  "rounded-control border border-edge bg-surface text-body text-ink transition-colors hover:border-ink-3";
const HEIGHT = "min-h-12 md:min-h-10";

/** CONTROL and BOX without a label over them. */
export const BARE_CONTROL = [
  "block w-full px-3 py-2",
  BORDER,
  HEIGHT,
  "placeholder:text-ink-3 disabled:bg-sunken disabled:text-ink-2 aria-invalid:border-danger",
].join(" ");

/** An input, a select or a text area. */
export const CONTROL = `mt-1 ${BARE_CONTROL}`;

export const BARE_BOX = [
  "flex w-full items-stretch overflow-hidden",
  BORDER,
  HEIGHT,
  "has-disabled:bg-sunken has-disabled:text-ink-2 has-aria-invalid:border-danger",
  "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ink",
].join(" ");

/** A box that looks like one control and holds more: a sign before the input, a button after it. */
export const BOX = `mt-1 ${BARE_BOX}`;

/** The input in a BOX, which draws the border and the ring for it. */
export const BARE =
  "w-full min-w-0 grow bg-transparent px-3 py-2 outline-none placeholder:text-ink-3";

/** On the desktop, a control as wide as its answer. In two columns it fills its column all the same (kit.css). */
export const SHORT = "short-answer";
export const MEDIUM = "medium-answer";

/** A checkbox or a radio button; its shape comes with it. */
export const TICK =
  "tick mt-0.5 size-5 shrink-0 border border-edge bg-surface checked:border-brand checked:bg-brand disabled:opacity-50 aria-invalid:border-danger";

export function Label(props: {
  for: string;
  /** It gets the mark of what has to be filled in. */
  required?: boolean;
  children: JSX.Element;
}): JSX.Element {
  return (
    <label
      for={props.for}
      class={["block text-small font-medium text-ink-2", { "is-required": props.required }]}
    >
      {props.children}
    </label>
  );
}

export function Hint(props: { id?: string; class?: string; children: JSX.Element }): JSX.Element {
  return (
    <p id={props.id} class={["text-small text-ink-3", props.class ?? "mt-1"]}>
      {props.children}
    </p>
  );
}

/** A longer text is cut in the sentence, at a space, and can be opened. */
const LONG = 120;
function cut(value: string): string {
  if (value.length <= LONG) return value;
  const start = value.slice(0, LONG);
  return `${start.slice(0, Math.max(start.lastIndexOf(" "), LONG / 2)).trimEnd()}…`;
}

/** "This is now 45,000. Your entry is kept, …" */
export function clashWords(
  text: UiText,
  now: { value: string; isText: boolean } | undefined,
  isWhole = false,
): string {
  if (!now) return text.changedMeanwhile;
  if (now.value === "") return text.changedTo(text.nothing);
  const value = isWhole ? now.value : cut(now.value);
  return text.changedTo(now.isText ? text.quoted(value) : value);
}

/** Under a field that the person changed: the record has another value by now. */
export function Clash(props: { id: string; name: string; label: string }): JSX.Element {
  const form = useForm();
  const text = useText();
  const [isWhole, setWhole] = createSignal(false);
  const now = createMemo(() => form.now(props.name));
  return (
    <Show when={form.isClashing(props.name)}>
      <div class="mt-1 flex flex-wrap items-center gap-x-4 text-small">
        <p
          id={props.id}
          class={[
            "min-w-0 text-attn [overflow-wrap:anywhere]",
            { "whitespace-pre-line": isWhole() },
          ]}
        >
          {clashWords(text, now(), isWhole())}
        </p>
        <Show when={(now()?.value.length ?? 0) > LONG}>
          <Button
            variant="quiet"
            size="small"
            class="-ms-3"
            aria-expanded={isWhole() ? "true" : "false"}
            aria-controls={props.id}
            onClick={() => setWhole((is) => !is)}
          >
            {isWhole() ? text.showLess : text.showAll}
          </Button>
        </Show>
        <Show when={now()}>
          <Button
            variant="quiet"
            size="small"
            class="-ms-3"
            aria-label={`${text.useThis}: ${props.label}`}
            onClick={() => form.useNow(props.name)}
          >
            {text.useThis}
          </Button>
        </Show>
      </div>
    </Show>
  );
}

/** How many fields are like that, when it is more than the one in sight. */
export function ClashCount(props: { class?: string }): JSX.Element {
  const form = useForm();
  const text = useText();
  return (
    <Show when={form.clashCount() > 1}>
      <p class={props.class}>{text.fieldsChanged(form.clashCount())}</p>
    </Show>
  );
}

export function Problem(props: { id: string; children: JSX.Element }): JSX.Element {
  return (
    <p id={props.id} class="mt-1 text-small font-medium [overflow-wrap:anywhere] text-danger">
      <CircleAlert class="me-1.5 inline size-4 align-text-bottom" />
      {props.children}
    </p>
  );
}
