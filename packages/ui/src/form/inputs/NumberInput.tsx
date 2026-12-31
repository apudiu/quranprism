import type { JSX } from "@solidjs/web";
import { Show, createUniqueId, merge, omit } from "solid-js";

import { localNumber } from "../../foundation/digits";
import { onlyNumbers } from "../../foundation/number-keys";
import { useUi } from "../../provider";
import { fractionAsDecimal, isLess, isStep, parseNumber } from "./number-text";
import { useInputs } from "./settings";
import { TypedInput, type ControlProps } from "./TypedInput";

/**
 * Days, hours or a percentage, inside a Field. A decimal string all the way, and
 * never changed to fit: 1.25 days in steps of 0.5 is said to be wrong, not
 * rounded. readNumber takes it from the sent form.
 */
export function NumberInput(
  props: ControlProps & {
    /** 0 unless it says otherwise; a correction can be less. */
    min?: string;
    max?: string;
    /**
     * "1" unless it says otherwise: whole numbers. "0.5" for half days, "0.01" for two
     * decimals, "any" for all. The arrows go by it, but never by less than a tenth.
     */
    step?: string;
    /** Behind the number: "days", "%". */
    unit?: string;
  },
): JSX.Element {
  const ui = useUi();
  const inputs = useInputs();
  const unit = createUniqueId();
  const min = (): string => props.min ?? "0";

  const step = (): string => props.step ?? "1";
  /** A hundredth says how exact a number can be. Nobody counts in it. */
  const pace = (): string => (step() === "any" || isLess(step(), "0.1") ? "1" : step());

  const write = (value: string): string => localNumber(value.replace("-", "\u2212"), ui.locale);

  const problem = (
    value: string | undefined,
    isUntouched: boolean,
    typed: string,
  ): string | undefined => {
    if (value === "" || isUntouched) return undefined;
    if (value === undefined) {
      const decimal = fractionAsDecimal(typed);
      return decimal ? inputs.text.writeDecimal(write(decimal)) : inputs.text.invalidNumber;
    }
    if (isLess(value, min())) return inputs.text.numberTooSmall(write(min()));
    if (props.max && isLess(props.max, value)) return inputs.text.numberTooLarge(write(props.max));
    return step() !== "any" && !isStep(value, step())
      ? inputs.text.numberStep(write(step()))
      : undefined;
  };

  const given = merge(omit(props, "min", "max", "step", "unit"), {
    read: parseNumber,
    write,
    inWords: (value: string) => [write(value), props.unit].filter(Boolean).join(" "),
    problem,
    // oxlint-disable-next-line solid/reactivity -- runs for a key
    ...onlyNumbers((typed, isUp, stepped) => {
      const value = parseNumber(typed);
      if (value === undefined) return undefined;
      const next = stepped(value, isUp, { step: pace(), min: min(), max: props.max });
      return next === undefined ? undefined : write(next);
    }),
    onPaste: (e: ClipboardEvent & { currentTarget: HTMLInputElement }) => {
      // The browser makes a space of the line break between two cells: 1 and 500
      // would be 1500. With a tab it is no number, and can be seen.
      const el = e.currentTarget;
      if (el.readOnly) return;
      const pasted = e.clipboardData?.getData("text/plain").trim() ?? "";
      if (!/[\r\n]/.test(pasted)) return;
      e.preventDefault();
      const cells = pasted.replace(/\s*[\r\n]\s*/g, "\t");
      // Typed by the browser, Ctrl+Z takes it back. Nothing newer can do that.
      // oxlint-disable-next-line typescript/no-deprecated
      if (document.execCommand?.("insertText", false, cells)) return;
      el.setRangeText(cells, el.selectionStart ?? 0, el.selectionEnd ?? 0, "end");
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
    },
    // The number keys of an iPhone have no minus.
    get inputmode() {
      return isLess(min(), "0") ? ("text" as const) : ("decimal" as const);
    },
    get "aria-describedby"() {
      const ids = [props["aria-describedby"], props.unit && unit].filter(Boolean);
      return ids.join(" ") || undefined;
    },
    get end() {
      return (
        <Show when={props.unit}>
          <span id={unit} class="flex shrink-0 items-center pe-3 text-small text-ink-3">
            {props.unit}
          </span>
        </Show>
      );
    },
  });
  return <TypedInput {...given} />;
}
