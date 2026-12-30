import { Dialog } from "@qp/ui/overlay";
import { LoaderCircle } from "@qp/ui/icons";
import type { JSX } from "@solidjs/web";
import { Errored, Loading, Show, createMemo } from "solid-js";

import { PartBroken } from "~/components/shell/Broken";
import { t } from "~/lib/i18n";

/** Over the page, where the box will be: without it a press seems to have done nothing. */
function OnItsWay(): JSX.Element {
  return (
    <p
      role="status"
      class="pointer-events-none fixed inset-x-0 top-1/3 z-50 flex animate-late justify-center px-4 [animation-delay:300ms]"
    >
      <span class="flex items-center gap-3 rounded-control border border-line bg-raised px-4 py-2.5 shadow-popup">
        <LoaderCircle class="animate-spin text-ink-2" />
        {t("shell.opening")}
      </span>
    </p>
  );
}

/**
 * Around a lazy() part, such as a box with a form: its script comes when it is first
 * needed, so the page stays small, and it stays from then on. When the script cannot be
 * had only this part says so. For a box, which has no place on the page, `onClose` makes
 * that a box as well: at the end of a long page nobody would see it.
 */
export function Later(props: {
  when: boolean;
  onClose?: () => void;
  children: JSX.Element;
}): JSX.Element {
  const isWanted = createMemo<boolean>((was) => was === true || props.when);
  return (
    <Show when={isWanted()}>
      <Errored
        fallback={(error, reset) => {
          const broken = (): JSX.Element => (
            <PartBroken message={t("shell.partFailed")} error={error()} reset={reset} />
          );
          return (
            <Show when={props.onClose} fallback={broken()}>
              <Dialog
                open={props.when}
                onOpenChange={(open) => {
                  if (!open) props.onClose?.();
                }}
                title={t("shell.pageFailedTitle")}
              >
                {broken()}
              </Dialog>
            </Show>
          );
        }}
      >
        <Loading
          fallback={
            <Show when={props.when && props.onClose}>
              <OnItsWay />
            </Show>
          }
        >
          {props.children}
        </Loading>
      </Errored>
    </Show>
  );
}
