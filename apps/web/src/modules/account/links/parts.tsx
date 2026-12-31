import type { ApiMutation } from "@qp/app/api-mutation";
import { Button } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { useMe } from "~/lib/account";
import { texts } from "~/lib/i18n";
import { pathTo } from "~/lib/pages";
import { useSession } from "~/lib/session";

import type { texts as en } from "./messages.en";

export const t = texts<typeof en>("modules/account/links");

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
