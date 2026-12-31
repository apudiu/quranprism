import { confirmEmailChange } from "@qp/api-client";
import { Button } from "@qp/ui/foundation";
import { SkeletonLines } from "@qp/ui/feedback";
import type { JSX } from "@solidjs/web";
import { Match, Switch } from "solid-js";

import { Page } from "~/components/Page";
import { pathTo } from "~/lib/pages";

import { Agree, Done, t } from "./parts";
import { useLink } from "./use-link";

/** Where both links lead that change the address of an account: each confirms its own side (ACC-6). */
export function ConfirmEmailChangePage(): JSX.Element {
  const link = useLink<void, { changed: boolean }>({
    mutationFn: (token) => confirmEmailChange({ token }),
    isRepeatable: true,
    isMine: (before, after, { changed }) =>
      changed ? before.email !== after.email : after.pending_email !== undefined,
  });
  const title = (): string => {
    switch (link.step()) {
      case "done":
        return link.answer()?.changed ? t("change.doneTitle") : t("change.halfTitle");
      case "dead":
        return t("dead.title");
      default:
        return t("change.title");
    }
  };
  return (
    <Page title={title()} width="narrow">
      <Switch>
        <Match when={link.step() === "wait"}>
          <SkeletonLines count={3} />
        </Match>
        <Match when={link.step() === "ask"}>
          <p>{t("change.text")}</p>
          <Agree
            save={link.save}
            label={t("change.confirm")}
            failed={t("change.failed")}
            codes={{ email_taken: t("change.taken") }}
          />
        </Match>
        <Match when={link.step() === "done"}>
          <Done
            text={link.answer()?.changed ? t("change.done") : t("change.half")}
            isOther={link.isOther()}
          />
        </Match>
        <Match when={link.step() === "dead" || link.step() === "none"}>
          <p>{link.step() === "dead" ? t("dead.change") : t("change.none")}</p>
          <p class="mt-6">
            <Button href={pathTo("/settings")}>{t("change.settings")}</Button>
          </p>
        </Match>
      </Switch>
    </Page>
  );
}
