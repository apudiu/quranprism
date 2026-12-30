import type { JSX } from "@solidjs/web";
import { Show, createMemo } from "solid-js";

import { Popover } from "../../../overlay/Popover";
import { Sheet } from "../../../overlay/Dialog";
import { useInputs } from "../settings";
import { Calendar, type CalendarProps } from "../Calendar";

export interface CalendarBoxProps extends Omit<CalendarProps, "start"> {
  start: string | undefined;
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The field that it stands under. */
  anchor: () => HTMLElement | undefined;
  /** Which of two dates is chosen now. */
  question?: string;
}

/** A calendar under its field; on the phone it comes from below, where the thumb is. */
export function CalendarBox(props: CalendarBoxProps): JSX.Element {
  const inputs = useInputs();
  // One that is opened again while it still closes starts anew, on the day that is chosen by now.
  const opening = createMemo<{ count: number; isOpen: boolean }>((last) => ({
    count: (last?.count ?? 0) + (props.open && !last?.isOpen ? 1 : 0),
    isOpen: props.open,
  }));
  const count = createMemo(() => opening().count);
  const content = (): JSX.Element => (
    <>
      <Show when={props.question}>
        <p aria-live="polite" class="mb-2 font-medium">
          {props.question}
        </p>
      </Show>
      <Show when={props.start}>
        {(start) => (
          <Show when={count()} keyed>
            <Calendar {...props} start={start()} />
          </Show>
        )}
      </Show>
    </>
  );
  // Turning the phone while it is open is no reason to begin again.
  const isWide = window.matchMedia("(width >= 48rem)").matches;
  return (
    <>
      {isWide ? (
        <Popover
          open={props.open}
          onOpenChange={props.onOpenChange}
          anchor={props.anchor}
          id={props.id}
          label={inputs.text.openCalendar}
        >
          {content()}
        </Popover>
      ) : (
        <Sheet open={props.open} onOpenChange={props.onOpenChange} title={inputs.text.openCalendar}>
          {content()}
        </Sheet>
      )}
    </>
  );
}
