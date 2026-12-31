import type { ApiMutation } from "@qp/app/api-mutation";
import { Button } from "@qp/ui/foundation";
import { SkeletonLines } from "@qp/ui/feedback";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { useMe } from "~/lib/account";
import { texts } from "~/lib/i18n";
import { t as shared } from "~/lib/i18n/t";
import { pathTo } from "~/lib/pages";
import { useSession } from "~/lib/session";

import type { texts as en } from "./messages.en";

export const t = texts<typeof en>("modules/account/links");

/**
 * Until the browser has looked for the link. When the app does not come, the page stays like this: so
 * after a while it says so, which only the style does. No link of the app: that one would need it.
 */
export function Waiting(): JSX.Element {
  return (
    <>
      <SkeletonLines count={3} />
      <div class="animate-late">
        <p class="mt-3">{t("late")}</p>
        <p class="mt-4">
          <Button href="" rel="external">
            {shared("ui.reload")}
          </Button>
        </p>
      </div>
    </>
  );
}

/** The one button of a page that a link leads to, and why it did not work. */
export function Agree(props: {
  save: ApiMutation<void>;
  label: string;
  failed: string;
  codes?: Record<string, string>;
}): JSX.Element {
  return (
    <div class="mt-6">
      <Button
        variant="primary"
        size="large"
        busy={props.save.isPending}
        disabled={props.save.isBlocked}
        onClick={() => void props.save.mutate()}
      >
        {props.label}
      </Button>
      <Show when={props.save.error}>
        {(error) => (
          <div class="mt-4">
            <ErrorNotice message={props.failed} error={error()} codes={props.codes} />
          </div>
        )}
      </Show>
    </div>
  );
}

/** That it worked, for whom, and what there is to do next. */
export function Done(props: { text: string; isOther: boolean }): JSX.Element {
  const { state } = useSession();
  const me = useMe();
  return (
    <>
      <p>{props.text}</p>
      <Show when={props.isOther && me.data}>
        {(person) => <p class="mt-3">{t("goOn.otherAccount", { email: person().email })}</p>}
      </Show>
      <p class="mt-6">
        <Show
          when={state() === "signed-in"}
          fallback={<Button href={pathTo("/sign-in")}>{t("goOn.signIn")}</Button>}
        >
          <Button href={pathTo("/")}>{t("goOn.listen")}</Button>
        </Show>
      </p>
    </>
  );
}
