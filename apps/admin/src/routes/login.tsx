import { ApiError } from "@qp/api-client";
import {
  Field,
  Form,
  FormErrors,
  PasswordInput,
  SubmitButton,
  newRecord,
  type FormCodes,
} from "@qp/ui/form";
import { useLocation, useNavigate } from "@solidjs/router";
import { Show, createEffect, createSignal, untrack } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Page } from "~/components/Page";
import { EndedNotice } from "~/components/shell/EndedNotice";
import { format, t } from "~/lib/i18n";
import { forgotPassword, safeRedirect } from "~/lib/paths";
import { useSession } from "~/lib/session";

/** A wrong password is not told from an unknown address: the API does not either. */
const codes: FormCodes = {
  invalid_credentials: { field: "password", text: t("auth.wrong") },
};

export default function Login() {
  const { signIn, restore, state } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = createSignal<unknown>(null);
  const [isBusy, setBusy] = createSignal(false);
  const [wait, setWait] = createSignal(0);

  // Not useSearchParams: it makes its memos when a parameter is first read, which is after this
  // page exists, and Solid reports that as unsafe.
  const to = (): string => safeRedirect(new URLSearchParams(location.search).get("redirect"));

  // The one place that leaves this page, for somebody who just signed in and for somebody who
  // was already. Going there from submit as well would race it.
  createEffect(
    () => (state() === "signed-in" ? to() : undefined),
    (address) => {
      if (address) navigate(address, { replace: true });
    },
  );

  // Counts down what the API asked for: until then every try would be refused (ACC-9).
  createEffect(
    () => wait() > 0,
    (isWaiting) => {
      if (!isWaiting) return;
      const timer = setInterval(() => setWait((n) => Math.max(0, n - 1)), 1_000);
      return () => clearInterval(timer);
    },
  );

  // Never true: signed in, the page goes, and the fields need not be emptied.
  const submit = async (fields: FormData): Promise<false> => {
    if (untrack(isBusy)) return false;
    const field = (name: string): string => {
      const value = fields.get(name);
      return typeof value === "string" ? value : "";
    };
    setError(null);
    setBusy(true);
    try {
      await signIn(field("email"), field("password"), untrack(to));
    } catch (why) {
      setError(why);
      if (why instanceof ApiError && why.status === 429) setWait(why.retryAfter ?? 0);
    } finally {
      setBusy(false);
    }
    return false;
  };

  return (
    <>
      <EndedNotice />
      <Page title={t("auth.signIn")} width="narrow">
        <Form
          record={newRecord("session")}
          save={{
            isPending: isBusy(),
            // Not while a session may still turn up: it would be another one.
            isBlocked: state() === "unknown" || wait() > 0,
            error: error(),
            reset: () => void setError(null),
          }}
          onSubmit={submit}
          codes={codes}
          autocomplete="on"
          class="flex flex-col gap-4"
        >
          <FormErrors />
          <Field
            name="email"
            label={t("auth.email")}
            type="email"
            autocomplete="username"
            autofocus
            required
            placeholder={t("auth.emailExample")}
          />
          <Field
            name="password"
            label={t("auth.password")}
            autocomplete="current-password"
            required
          >
            {(control) => <PasswordInput {...control} />}
          </Field>
          <SubmitButton class="mt-2">{t("auth.signIn")}</SubmitButton>
        </Form>
        <Show when={wait() > 0}>
          <p class="figures mt-4 text-small text-ink-2">
            {t("auth.waitSeconds", { count: format.number(wait()) })}
          </p>
        </Show>
        <Show when={state() === "unreachable" && !error()}>
          <div class="mt-4">
            <ErrorNotice message={t("errors.network")} onRetry={() => void restore()} />
          </div>
        </Show>
        <Show when={forgotPassword()}>
          {(address) => (
            <p class="mt-4">
              <a
                href={address()}
                class="touch-target text-brand underline-offset-2 hover:underline"
              >
                {t("auth.forgotPassword")}
              </a>
            </p>
          )}
        </Show>
      </Page>
    </>
  );
}
