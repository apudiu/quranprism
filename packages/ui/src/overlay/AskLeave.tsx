import type { JSX } from "@solidjs/web";
import { Show, createEffect, createSignal, onSettled, untrack } from "solid-js";

import { useText } from "../provider";
import { atRiskIn, type AtRisk } from "./at-risk";
import { Confirm } from "./Confirm";

/**
 * The one question before something typed is lost, wherever that is: on the way
 * to another page, or out of a dialog. Stay is the default. Where nobody can leave
 * while a save runs there is no `leave`: it says so, and offers only to stay. A question
 * about a save goes when it is answered; where it failed, it is about what was typed.
 */
export function useAskLeave(): readonly [
  ask: (what: AtRisk, leave: (() => void) | undefined) => void,
  Question: () => JSX.Element,
] {
  const text = useText();
  const [asked, setAsked] = createSignal<{ what: AtRisk; leave: (() => void) | undefined } | null>(
    null,
  );
  /** It was asked while something was being saved. */
  const [isAboutSave, setAboutSave] = createSignal(false);
  // Closed when its place goes away, too.
  const [isOpen, setOpen] = createSignal(false, { ownedWrite: true });
  const isSaving = (): boolean => asked()?.what === "saving";
  const mustStay = (): boolean => asked() !== null && asked()?.leave === undefined;

  const ask = (what: AtRisk, leave: (() => void) | undefined): void => {
    // Without a connection the box may not load; the browser's own then asks.
    import("./live/confirm").then(
      () => {
        setAsked({ what, leave });
        setAboutSave(what === "saving");
        setOpen(true);
      },
      () => {
        if (leave && window.confirm(what === "saving" ? text.leaveSavingText : text.leaveText))
          leave();
      },
    );
  };

  return [
    ask,
    () => {
      // A dialog may close by itself while it asks, and open again.
      onSettled(() => () => void setOpen(false));
      createEffect(
        () => isOpen() && isAboutSave(),
        (isWaiting) => {
          if (!isWaiting) return;
          const look = (): void => {
            const risk = atRiskIn(document);
            if (risk === "saving") return;
            const leave = untrack(asked)?.leave;
            if (risk && leave) setAsked({ what: risk, leave });
            else setOpen(false);
          };
          const observer = new MutationObserver(look);
          observer.observe(document.body, {
            subtree: true,
            // A form may go with its save.
            childList: true,
            attributeFilter: ["data-saving", "data-unsaved"],
          });
          // Answered while the box was on its way.
          look();
          return () => observer.disconnect();
        },
      );
      return (
        <Show when={asked()}>
          <Confirm
            open={isOpen()}
            onOpenChange={setOpen}
            title={
              mustStay() ? text.savingTitle : isSaving() ? text.leaveSavingTitle : text.leaveTitle
            }
            text={mustStay() ? text.savingText : isSaving() ? text.leaveSavingText : text.leaveText}
            action={mustStay() ? undefined : text.leave}
            cancel={text.stay}
            danger
            onConfirm={() => untrack(asked)?.leave?.()}
          />
        </Show>
      );
    },
  ];
}
