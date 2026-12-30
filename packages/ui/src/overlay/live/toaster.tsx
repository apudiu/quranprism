import * as Toast from "@kobalte/core/toast";
import type { JSX } from "@solidjs/web";

import { Check, LoaderCircle, X } from "../../icons";
import { useText } from "../../provider";

export function addToast(text: string): void {
  Toast.toaster.show((props) => <Message id={props.toastId} text={text} />);
}

export const clearAll = (): void => Toast.toaster.clear();

export function addWait(text: string): () => void {
  const id = Toast.toaster.show((props) => <Message id={props.toastId} text={text} isWaiting />);
  return () => void Toast.toaster.dismiss(id);
}

/**
 * The list is there, and empty, before the first message: a screen reader only
 * announces what is added to a place it already watches. It says each message
 * once, so the messages themselves are not live.
 */
export function ToastRegion(): JSX.Element {
  const text = useText();
  return (
    <Toast.Region duration={5000} limit={3} aria-label={text.notices}>
      <Toast.List
        aria-live="polite"
        aria-relevant="additions"
        // Above Save and Discard where a form has them at the bottom, and above the way back to the top.
        class="pointer-events-none fixed inset-x-4 top-16 z-60 flex flex-col items-center gap-2 outline-none md:inset-x-auto md:top-auto md:right-6 md:bottom-6 md:items-end md:in-[body:has([data-save-bar],[data-back-to-top])]:bottom-20"
      />
    </Toast.Region>
  );
}

/** Long enough to read it at leisure: about 14 letters in a second. */
export const timeToRead = (text: string): number =>
  Math.min(12_000, Math.max(5_000, text.length * 70));

function Message(props: { id: number; text: string; isWaiting?: boolean }): JSX.Element {
  const text = useText();
  return (
    <Toast.Root
      toastId={props.id}
      persistent={props.isWaiting}
      duration={timeToRead(props.text)}
      role={undefined}
      aria-live={undefined}
      aria-atomic={undefined}
      tabindex={-1}
      class="pointer-events-auto flex w-full max-w-100 items-center gap-3 rounded-control border border-line bg-raised py-1 pr-1 pl-4 shadow-popup outline-none data-closed:animate-rise-out data-opened:animate-rise-in md:w-auto md:min-w-72"
    >
      {props.isWaiting ? (
        <LoaderCircle class="animate-spin text-ink-2" />
      ) : (
        <Check class="text-ink-2" />
      )}
      <Toast.Title class="min-w-0 grow py-1.5 [overflow-wrap:anywhere]">{props.text}</Toast.Title>
      <Toast.CloseButton
        aria-label={text.close}
        class="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-2 hover:bg-sunken hover:text-ink md:size-9"
      >
        <X class="size-4.5" />
      </Toast.CloseButton>
    </Toast.Root>
  );
}
