import type { JSX } from "@solidjs/web";
import { Show, createEffect, createMemo, createUniqueId, omit, untrack } from "solid-js";

import type { FieldControl } from "../../form";
import { IconButton } from "../../foundation/Button";
import { formatBytes } from "../../foundation/bytes";
import { LoaderCircle, Upload, X } from "../../icons";
import { useUi } from "../../provider";
import { useForm } from "../base/context";
import { BOX, Problem } from "../base/parts";
import { useInputs } from "./settings";

export type FileInputProps = FieldControl & {
  /** What the browser offers first, as for an <input>: ".pdf,.jpg". Another kind is refused here. */
  accept?: string;
  /** What is larger is refused before it is sent. */
  maxBytes?: number;
  disabled?: boolean;
  /**
   * The file, as soon as it is chosen, and undefined when it is taken away. One that cannot be
   * used (its kind, its size) is not given. For a file that is uploaded at once answer with the
   * promise of that: a form that is sent meanwhile waits for it.
   */
  onPick?: (file: File | undefined) => unknown;
  /** It is on its way. */
  busy?: boolean;
  /** Why the server did not take this file. Another one has to be chosen. */
  problem?: string;
  ref?: (el: HTMLInputElement) => void;
};

/** "PDF", "a.jpg" and "image/*" against what an <input> takes in `accept`. */
function isAccepted(file: File, accept: string): boolean {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept
    .toLowerCase()
    .split(",")
    .map((one) => one.trim())
    .some((one) =>
      one.startsWith(".")
        ? name.endsWith(one)
        : one.endsWith("/*")
          ? type.startsWith(one.slice(0, -1))
          : type === one,
    );
}

/**
 * One file, inside a Field: pressed, reached with the keyboard, or dropped onto it. What is
 * wrong with it stands under it at once, and not first when the form is sent. The form sends
 * the file itself; one that is uploaded when it is chosen uses onPick.
 *
 *   <Field name="document" label={…} hint={…} required>
 *     {(c) => <FileInput {...c} accept=".pdf,.jpg" maxBytes={20_000_000} />}
 *   </Field>
 */
export function FileInput(props: FileInputProps): JSX.Element {
  const form = useForm();
  const ui = useUi();
  const inputs = useInputs();
  const id = createUniqueId();
  let input: HTMLInputElement | undefined;
  const rest = omit(
    props,
    "class",
    "maxBytes",
    "onPick",
    "busy",
    "problem",
    "ref",
    "aria-describedby",
    "aria-invalid",
  );

  /** Also after a reset, which empties the input without a word. */
  const file = createMemo((): File | undefined => {
    form.version();
    return input?.files?.[0];
  });
  const wrongWith = (one: File): string | undefined => {
    if (props.accept && !isAccepted(one, props.accept)) return inputs.text.fileOfOtherKind;
    if (one.size === 0) return inputs.text.fileEmpty;
    if (props.maxBytes !== undefined && one.size > props.maxBytes) {
      return inputs.text.fileTooLarge(
        formatBytes(one.size, ui.locale),
        formatBytes(props.maxBytes, ui.locale),
      );
    }
    return undefined;
  };
  const problem = createMemo((): string | undefined => {
    const one = file();
    return one && (wrongWith(one) ?? props.problem);
  });
  createEffect(
    () => problem() ?? (props.required && !file() ? inputs.text.chooseFile : ""),
    (message) => input?.setCustomValidity(message),
  );
  const pick = (): void => {
    const one = input?.files?.[0];
    const isUsable = one !== undefined && untrack(() => wrongWith(one)) === undefined;
    const answer = props.onPick?.(isUsable ? one : undefined);
    if (answer instanceof Promise) form.waitFor(answer);
  };
  /** The Field says it as well once the form was sent: once is enough. */
  const isTold = (): boolean => props["aria-invalid"] === "true";

  return (
    <>
      <div class={[BOX, "relative items-center"]}>
        {/* Over the whole box, so that a file can be dropped anywhere on it. */}
        <input
          {...rest}
          ref={[(el) => (input = el), (el) => props.ref?.(el)]}
          type="file"
          class="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
          aria-invalid={problem() ? "true" : props["aria-invalid"]}
          aria-busy={props.busy ? "true" : undefined}
          aria-describedby={
            [
              file() && `${id}-file`,
              problem() && !isTold() && `${id}-problem`,
              props["aria-describedby"],
            ]
              .filter(Boolean)
              .join(" ") || undefined
          }
          onChange={pick}
        />
        <span class="pointer-events-none flex min-w-0 grow items-center gap-2 px-3 py-2">
          <Show when={props.busy} fallback={<Upload class="size-4.5 shrink-0 text-ink-2" />}>
            <LoaderCircle class="size-4.5 shrink-0 animate-spin text-ink-2" />
          </Show>
          <Show when={file()} fallback={<span class="text-ink-2">{inputs.text.chooseOrDrop}</span>}>
            {(one) => (
              <span id={`${id}-file`} class="flex min-w-0 grow items-baseline gap-2">
                <bdi class="truncate">{one().name}</bdi>
                <span class="figures shrink-0 text-small text-ink-2">
                  {formatBytes(one().size, ui.locale)}
                </span>
              </span>
            )}
          </Show>
        </span>
        <Show when={file() && !props.disabled}>
          <IconButton
            icon={X}
            label={inputs.text.removeFile}
            class="relative shrink-0"
            onClick={() => {
              if (!input) return;
              input.value = "";
              input.dispatchEvent(new Event("change", { bubbles: true }));
              input.dispatchEvent(new InputEvent("input", { bubbles: true }));
              input.focus();
            }}
          />
        </Show>
      </div>
      <p role="status" class="sr-only">
        {props.busy ? inputs.text.uploading : ""}
      </p>
      <Show when={!isTold() && problem()}>
        {(text) => <Problem id={`${id}-problem`}>{text()}</Problem>}
      </Show>
    </>
  );
}
