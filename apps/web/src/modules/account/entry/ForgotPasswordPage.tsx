import { forgotPassword } from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import { Form, FormActions, FormErrors, SubmitButton, newRecord } from "@qp/ui/form";
import { Button } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show, createSignal } from "solid-js";

import { Page } from "~/components/Page";
import { SendAgain, mailWasSent } from "~/components/account/SendAgain";
import { EmailField, typed } from "~/components/account/fields";
import { useHeadingAt } from "~/components/account/use-heading";
import { texts } from "~/lib/i18n";
import { pathTo } from "~/lib/pages";

import type { texts as en } from "./messages.en";

const t = texts<typeof en>("modules/account/entry");

/** Asks for the link to a new password (ACC-3). What it says next is the same for every address. */
export function ForgotPasswordPage(): JSX.Element {
  const [sentTo, setSentTo] = createSignal<string>();
  const ask = useApiMutation<string, unknown>({
    isForGuests: true,
    isRepeatable: true,
    mutationFn: (email) => forgotPassword({ email }),
    onSuccess: (_, email) => {
      mailWasSent();
      setSentTo(email);
    },
  });
  useHeadingAt(() => (sentTo() === undefined ? "ask" : "sent"));
  return (
    <Page
      title={sentTo() === undefined ? t("forgot.title") : t("forgot.sentTitle")}
      back={{ href: pathTo("/sign-in"), label: t("signIn.title") }}
      width="narrow"
    >
      <Show
        when={sentTo()}
        fallback={
          <>
            <p>{t("forgot.text")}</p>
            <Form
              record={newRecord("reset")}
              save={ask}
              onSubmit={(fields) => ask.mutate(typed(fields, "email").trim())}
              codes={{ invalid_email: { field: "email", text: t("signUp.invalidEmail") } }}
              autocomplete="on"
              class="form-short mt-6"
            >
              <FormErrors />
              <EmailField autocomplete="username" autofocus />
              <FormActions>
                <SubmitButton>{t("forgot.submit")}</SubmitButton>
              </FormActions>
            </Form>
          </>
        }
      >
        {(email) => (
          <>
            <p>{t("forgot.sent", { email: email() })}</p>
            <p class="mt-3">{t("forgot.sentHint")}</p>
            <div class="mt-6">
              <SendAgain mail="password" email={email()} />
            </div>
            <p class="mt-4">
              <Button variant="quiet" class="-ms-3" onClick={() => setSentTo(undefined)}>
                {t("forgot.another")}
              </Button>
            </p>
          </>
        )}
      </Show>
    </Page>
  );
}
