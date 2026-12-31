import { signUp, type SignupRequest } from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import {
  Checkbox,
  Field,
  Form,
  FormActions,
  FormErrors,
  SubmitButton,
  newRecord,
} from "@qp/ui/form";
import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { For, Show, createEffect, untrack } from "solid-js";

import { Page } from "~/components/Page";
import { mailWasSent } from "~/components/account/SendAgain";
import { EmailField, NewPasswordField, passwordProblem, typed } from "~/components/account/fields";
import { words as w } from "~/components/account/words";
import { locale, texts } from "~/lib/i18n";
import type { Language } from "~/lib/i18n/languages";
import { t as shared } from "~/lib/i18n/t";
import { linkTo, pathTo } from "~/lib/pages";
import { comesBack, returnTo } from "~/lib/return-to";
import { useSession } from "~/lib/session";

import type { texts as en } from "./messages.en";

const t = texts<typeof en>("modules/account/entry");

/** What an account adds, once its page is there: nothing is promised that does not work yet. */
const WITH_ONE = [
  { path: "/playlists", key: "signUp.playlists" },
  { path: "/bookmarks", key: "signUp.bookmarks" },
  { path: "/history", key: "signUp.history" },
  { path: "/settings", key: "signUp.settings" },
] as const;

const LEGAL = [
  { path: "/terms", name: "nav.terms" },
  { path: "/privacy", name: "nav.privacy" },
] as const;

/** What is sent. The form asks for the box; the API hears what the box said, and never more than that. */
export const requestOf = (fields: FormData, language: Language): SignupRequest => ({
  name: typed(fields, "name").trim(),
  email: typed(fields, "email").trim(),
  password: typed(fields, "password"),
  ui_language: language,
  tos_accepted: fields.has("tos_accepted"),
  terms_version: "2026-12-31",
});

/** Creates an account (ACC-1), signs in with it, and leads to what comes next: the email. */
export function SignUpPage(): JSX.Element {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  /** Signed in by this page: that leads to the email, and not back. */
  let isNew = false;
  const next = (): string => pathTo("/verify-email");

  createEffect(
    () =>
      session.state() === "signed-in" ? (returnTo(location.search) ?? pathTo("/")) : undefined,
    (address) => {
      if (address && !isNew) navigate(address, { replace: true });
    },
  );

  const create = useApiMutation<SignupRequest, void>({
    isForGuests: true,
    isRepeatable: true,
    mutationFn: async (one) => {
      await signUp(one);
      mailWasSent();
      isNew = true;
      // The account is there. Without this they sign in themselves, once they have found the email.
      await session.signIn(one.email, one.password, untrack(next)).catch(() => undefined);
    },
    onSuccess: () => navigate(untrack(next), { replace: true }),
  });

  return (
    <Page title={t("signUp.title")} width="narrow">
      <p>{t("signUp.listening")}</p>
      <p class="mt-3">{t("signUp.with")}</p>
      <ul class="mt-1 list-disc ps-6">
        <For each={WITH_ONE.filter((one) => linkTo(one.path))}>
          {(one) => <li>{t(one.key)}</li>}
        </For>
      </ul>
      <Form
        record={newRecord("account")}
        save={create}
        onSubmit={(fields) => create.mutate(requestOf(fields, untrack(locale)))}
        check={(fields) => ({ password: passwordProblem(typed(fields, "password")) })}
        codes={{
          email_taken: { field: "email", text: t("signUp.taken") },
          invalid_email: { field: "email", text: t("signUp.invalidEmail") },
          password_too_short: { field: "password", text: w("fields.passwordTooShort") },
          password_too_long: { field: "password", text: w("fields.passwordTooLong") },
          terms_not_accepted: { field: "tos_accepted", text: t("signUp.agreeFirst") },
        }}
        autocomplete="on"
        class="form-short mt-6"
      >
        <FormErrors />
        <Field
          name="name"
          label={t("signUp.name")}
          hint={t("signUp.nameHint")}
          autocomplete="name"
          maxlength={100}
          required
          dir="auto"
          controlClass="from-page-edge"
        />
        <EmailField autocomplete="username" hint={t("signUp.emailHint")} />
        <NewPasswordField name="password" label={w("fields.password")} />
        <div>
          <Checkbox name="tos_accepted" label={t("signUp.agree")} required />
          <p class="flex flex-wrap gap-x-4 ps-8 text-small">
            <For each={LEGAL}>
              {(one) => (
                <Show when={linkTo(one.path)}>
                  {(address) => (
                    // What was typed stays where it is.
                    <a
                      href={address()}
                      target="_blank"
                      class="touch-target text-brand underline underline-offset-2"
                    >
                      {shared(one.name)}
                    </a>
                  )}
                </Show>
              )}
            </For>
          </p>
        </div>
        <FormActions>
          <SubmitButton>{t("signUp.submit")}</SubmitButton>
        </FormActions>
      </Form>
      <p class="mt-8">
        {t("signUp.have")}{" "}
        <a href={comesBack("/sign-in", location)} class="text-brand underline underline-offset-2">
          {t("signIn.submit")}
        </a>
      </p>
    </Page>
  );
}
