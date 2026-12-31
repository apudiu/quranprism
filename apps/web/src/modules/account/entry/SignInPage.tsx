import { ApiError } from "@qp/api-client";
import { Form, FormActions, FormErrors, SubmitButton, newRecord } from "@qp/ui/form";
import { useLocation, useNavigate } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Show, createEffect, createSignal, untrack } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Page } from "~/components/Page";
import { useCountdown } from "~/components/account/countdown";
import { EmailField, PasswordField, typed } from "~/components/account/fields";
import { words as w } from "~/components/account/words";
import { wait as waitText } from "~/lib/errors";
import { texts } from "~/lib/i18n";
import { t as shared } from "~/lib/i18n/t";
import { pathTo } from "~/lib/pages";
import { comesBack, returnTo } from "~/lib/return-to";
import { useSession } from "~/lib/session";

import type { texts as en } from "./messages.en";

const t = texts<typeof en>("modules/account/entry");

/** Too many tries from this network: whatever address is typed. */
const EVERY = "";
/** The API takes both for the same address. */
const keyOf = (email: string): string => email.trim().toLowerCase();
const isLock = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status === 429;

/** Signs in, and goes back to where somebody was (ACC-4, ACC-9). */
export function SignInPage(): JSX.Element {
  const { signIn, restore, state } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = createSignal<unknown>();
  const [isBusy, setBusy] = createSignal(false);
  /** After too many wrong passwords every try would be refused until then. */
  const [left, wait] = useCountdown();
  /** Until when, for each address: the API locks one (ACC-9), and the others can sign in here. */
  const locks = new Map<string, { until: number; why: ApiError }>();
  const lockOf = (email: string) =>
    [locks.get(EVERY), locks.get(keyOf(email))].find((one) => one && one.until > Date.now());
  const onInput = (e: Event): void => {
    if (!(e.target instanceof HTMLInputElement) || e.target.type !== "email") return;
    const lock = lockOf(e.target.value);
    wait(lock ? (lock.until - Date.now()) / 1_000 : 0);
    if (lock) setError(lock.why);
    else if (isLock(untrack(error))) setError(undefined);
  };
  // Not a signal, which a second press in the same moment would still find as it was.
  let isRunning = false;
  const to = (): string => returnTo(location.search) ?? pathTo("/");

  // The one place that leads on, also for whoever is signed in already.
  createEffect(
    () => (state() === "signed-in" ? to() : undefined),
    (address) => {
      if (address) navigate(address, { replace: true });
    },
  );

  /** Never true: signed in, the page goes, and the fields need not be emptied. */
  const submit = async (fields: FormData): Promise<false> => {
    if (isRunning) return false;
    isRunning = true;
    setError(undefined);
    setBusy(true);
    const email = typed(fields, "email");
    try {
      await signIn(email, typed(fields, "password"), untrack(to));
    } catch (why) {
      if (isLock(why)) {
        const seconds = why.retryAfter ?? 60;
        const whose = why.code === "account_locked" ? keyOf(email) : EVERY;
        locks.set(whose, { until: Date.now() + seconds * 1_000, why });
        wait(seconds);
      }
      setError(why);
    } finally {
      isRunning = false;
      setBusy(false);
    }
    return false;
  };

  return (
    <Page title={t("signIn.title")} width="narrow">
      <div onInput={onInput}>
        <Form
          record={newRecord("session")}
          save={{
            get isPending() {
              return isBusy();
            },
            // Not while a session may still turn up: it would be another one.
            get isBlocked() {
              return state() === "unknown" || left() > 0;
            },
            get error() {
              return error();
            },
            reset: () => void setError(undefined),
          }}
          onSubmit={submit}
          codes={{
            // A wrong password is not told from an address without an account: the API does not either.
            invalid_credentials: { field: "password", text: t("signIn.wrong") },
            account_locked: t("signIn.locked"),
          }}
          autocomplete="on"
          class="form-short"
        >
          <FormErrors />
          <EmailField autocomplete="username" autofocus />
          <PasswordField name="password" label={w("fields.password")} />
          <p>
            <a
              href={pathTo("/forgot-password")}
              class="touch-target text-brand underline-offset-2 hover:underline"
            >
              {t("signIn.forgot")}
            </a>
          </p>
          <FormActions>
            <SubmitButton>{t("signIn.submit")}</SubmitButton>
          </FormActions>
        </Form>
      </div>
      <Show when={left() > 0}>
        <p class="figures mt-4 text-small text-ink-2">{waitText(left())}</p>
      </Show>
      <Show when={state() === "unreachable" && !error()}>
        <div class="mt-4">
          <ErrorNotice message={shared("errors.network")} onRetry={() => void restore()} />
        </div>
      </Show>
      <p class="mt-8">
        {t("signIn.none")}{" "}
        <a href={comesBack("/sign-up", location)} class="text-brand underline underline-offset-2">
          {t("signIn.create")}
        </a>
      </p>
    </Page>
  );
}
