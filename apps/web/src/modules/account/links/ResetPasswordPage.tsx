import { resetPassword } from "@qp/api-client";
import { Form, FormActions, FormErrors, SubmitButton, newRecord } from "@qp/ui/form";
import { Button } from "@qp/ui/foundation";
import { SkeletonLines } from "@qp/ui/feedback";
import type { JSX } from "@solidjs/web";
import { Match, Switch, untrack } from "solid-js";

import { Page } from "~/components/Page";
import { NewPasswordField, passwordProblem, typed } from "~/components/account/fields";
import { words as w } from "~/components/account/words";
import { pathTo } from "~/lib/pages";
import { useSession } from "~/lib/session";

import { Done, t } from "./parts";
import { useLink } from "./use-link";

/** Where the link leads that gives a new password (ACC-3). It ends every session of the account. */
export function ResetPasswordPage(): JSX.Element {
  const { restore, state } = useSession();
  const link = useLink<string, void>({
    mutationFn: async (token, new_password) => {
      await resetPassword({ token, new_password });
      // It may have been the account that is open here, and its session is over then.
      if (untrack(state) === "signed-in") await restore();
    },
    // Whose session goes on was not meant.
    isMine: () => false,
  });
  const title = (): string => {
    switch (link.step()) {
      case "done":
        return t("reset.doneTitle");
      case "dead":
        return t("dead.title");
      default:
        return t("reset.title");
    }
  };
  return (
    <Page title={title()} width="narrow">
      <Switch>
        <Match when={link.step() === "wait"}>
          <SkeletonLines count={3} />
        </Match>
        <Match when={link.step() === "ask"}>
          <p>{t("reset.text")}</p>
          <Form
            record={newRecord("password")}
            save={link.save}
            onSubmit={(fields) => link.save.mutate(typed(fields, "new_password"))}
            check={(fields) => ({ new_password: passwordProblem(typed(fields, "new_password")) })}
            codes={{
              password_too_short: { field: "new_password", text: w("fields.passwordTooShort") },
              password_too_long: { field: "new_password", text: w("fields.passwordTooLong") },
            }}
            autocomplete="on"
            class="form-short mt-6"
          >
            <FormErrors />
            <NewPasswordField name="new_password" label={w("fields.newPassword")} />
            <FormActions>
              <SubmitButton>{t("reset.submit")}</SubmitButton>
            </FormActions>
          </Form>
        </Match>
        <Match when={link.step() === "done"}>
          <Done text={t("reset.done")} isOther={link.isOther()} />
        </Match>
        <Match when={link.step() === "dead" || link.step() === "none"}>
          <p>{link.step() === "dead" ? t("dead.reset") : t("reset.none")}</p>
          <p class="mt-6">
            <Button href={pathTo("/forgot-password")}>{t("reset.again")}</Button>
          </p>
        </Match>
      </Switch>
    </Page>
  );
}
