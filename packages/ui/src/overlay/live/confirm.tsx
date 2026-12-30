import * as AlertDialog from "@kobalte/core/alert-dialog";
import type { JSX } from "@solidjs/web";
import { Show, createEffect, createMemo, createSignal, createUniqueId, untrack } from "solid-js";

import { isSending, keyOf, newRecord, slowly, type FormSave } from "../../form/base/context";
import { CONTROL, Label, Problem } from "../../form/base/parts";
import { latinDigits } from "../../foundation/digits";
import { Button } from "../../foundation/Button";
import { useUi } from "../../provider";
import { useAskLeave } from "../AskLeave";
import { atRiskIn } from "../at-risk";
import type { ConfirmProps } from "../Confirm";
import { giveBack, isInside } from "../opener";
import { SCRIM } from "./dialog";
import { ignoreEarly } from "./early";

/** As it was meant: small or capital, Bangla or Latin digits, spaces around it. */
const plain = (text: string): string =>
  latinDigits(text).normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

const IDLE: FormSave = { isPending: false, isBlocked: false };

let questions = 0;

export function ConfirmBox(
  props: ConfirmProps & {
    opener: () => HTMLElement | null;
    /** Form and its parts, when there are fields. */
    form: typeof import("../../form") | undefined;
  },
): JSX.Element {
  const ui = useUi();
  const [ask, Question] = useAskLeave();
  const id = createUniqueId();
  const [mistyped, setMistyped] = createSignal(false);
  let cancel: HTMLButtonElement | undefined;
  let input: HTMLInputElement | undefined;
  let box: HTMLElement | undefined;
  // Not a signal: two presses can come before one would change.
  let running = false;

  /**
   * The same one as long as the box is there. Its title may change while it is
   * open, "Publish 3 recordings?", and what was typed or sent has to survive that.
   */
  const question = newRecord("question", String(++questions));
  const isOpen = createMemo(() => props.open);
  createEffect(isOpen, (open) => {
    setMistyped(false);
    if (!open) return;
    return untrack(() => {
      props.save?.begin?.(keyOf(question));
      return props.save?.asks?.();
    });
  });

  // oxlint-disable-next-line solid/reactivity -- slowly tracks it
  const isSlow = slowly(() => props.save?.waitsFor !== undefined);
  const waitsFor = (): string | undefined => {
    if (!isSlow()) return undefined;
    return props.save?.waitsFor === "saving" ? ui.text.stillSaving : ui.text.readingAgain;
  };

  const words = (error: unknown): string => {
    // A code that belongs to a field has its words there.
    const own = Object.entries(props.codes ?? {}).map(([code, said]) => [
      code,
      typeof said === "string" ? said : said.text,
    ]);
    return ui.errorText(error, Object.fromEntries(own) as Record<string, string>);
  };

  const press = (): void => {
    if (props.typed !== undefined && plain(input?.value ?? "") !== plain(props.typed)) {
      setMistyped(true);
      input?.focus();
      return;
    }
    setMistyped(false);
    if (props.fields) box?.querySelector("form")?.requestSubmit();
    else void confirm(new FormData());
  };
  /** Never true: the box goes, and its fields are not to be emptied before it is gone. */
  const confirm = async (fields: FormData): Promise<false> => {
    if (running) return false;
    running = true;
    try {
      const answer = await props.onConfirm(fields);
      if (props.save ? answer === true : answer !== false) props.onOpenChange(false);
    } finally {
      running = false;
    }
    return false;
  };

  return (
    <AlertDialog.Root
      open={props.open}
      onOpenChange={(open) => {
        // What runs cannot be called back, and its answer has to be seen.
        if (isSending(props.save)) return;
        const risk = open ? undefined : atRiskIn(box);
        // oxlint-disable-next-line solid/reactivity -- runs once somebody answered
        if (risk) ask(risk, () => props.onOpenChange(false));
        else props.onOpenChange(open);
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay class={SCRIM} />
        <AlertDialog.Content
          ref={(el: HTMLElement) => {
            box = el;
            ignoreEarly(el);
          }}
          class="fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[calc(100dvh-2rem)] max-w-120 -translate-y-1/2 overflow-y-auto rounded-dialog border border-line bg-raised p-5 shadow-dialog outline-none data-expanded:animate-rise-in data-closed:animate-rise-out md:p-6"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            // Kobalte asks again when something in it is made anew, also while it closes.
            // Without going there: with large text the title would be out of sight.
            if (props.open && !isInside(box)) cancel?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            giveBack(props.opener());
          }}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <AlertDialog.Title class="text-heading leading-[1.4] [overflow-wrap:anywhere]">
            {props.title}
          </AlertDialog.Title>
          <AlertDialog.Description class="mt-2 text-ink-2">{props.text}</AlertDialog.Description>

          <Show when={props.typed}>
            {(typed) => (
              <div class="mt-4">
                <Label for={id}>{ui.text.typeToConfirm(typed())}</Label>
                <input
                  id={id}
                  ref={input}
                  type="text"
                  autocomplete="off"
                  spellcheck="false"
                  class={CONTROL}
                  aria-invalid={mistyped() ? "true" : undefined}
                  aria-describedby={mistyped() ? `${id}-problem` : undefined}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.isComposing) press();
                  }}
                />
                <Show when={mistyped()}>
                  <Problem id={`${id}-problem`}>{ui.text.typedWrong}</Problem>
                </Show>
              </div>
            )}
          </Show>

          <Show
            when={props.fields && props.form}
            keyed
            fallback={
              <>
                <p role="status" class={waitsFor() ? "mt-4 text-small text-ink-2" : "sr-only"}>
                  {waitsFor()}
                </p>
                <Show when={props.save?.error}>
                  {(error) => (
                    <p role="alert" class="mt-4 text-small font-medium text-danger">
                      {words(error())}
                    </p>
                  )}
                </Show>
              </>
            }
          >
            {({ Form, FormErrors }) => (
              <Form
                record={question}
                save={props.save ?? IDLE}
                codes={props.codes}
                check={props.check}
                onSubmit={confirm}
                class="mt-4 grid gap-4"
              >
                <div class="empty:hidden">
                  <FormErrors />
                </div>
                {props.fields?.()}
              </Form>
            )}
          </Show>

          <Show when={props.open && props.save?.isGone}>
            <p role="alert" class="mt-4 text-small font-medium text-danger">
              {ui.text.gone}
            </p>
          </Show>

          <div class="mt-6 flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <Button
              ref={cancel}
              disabled={isSending(props.save)}
              onClick={() => props.onOpenChange(false)}
            >
              {props.cancel ?? ui.text.cancel}
            </Button>
            <Show when={props.action}>
              <Button
                variant={props.danger ? "danger" : "primary"}
                busy={props.save?.isPending}
                disabled={props.save?.isBlocked}
                onClick={press}
              >
                {props.action}
              </Button>
            </Show>
          </div>
          <Question />
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
