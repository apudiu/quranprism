import { resendVerification, verifyEmail, type Me } from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import { Form, FormActions, FormErrors, SubmitButton, newRecord } from "@qp/ui/form";
import { Button } from "@qp/ui/foundation";
import { SkeletonLines } from "@qp/ui/feedback";
import type { JSX } from "@solidjs/web";
import { Match, Show, Switch, createSignal } from "solid-js";

import { Page } from "~/components/Page";
import { ChangeEmail } from "~/components/account/ChangeEmail";
import { SendAgain, mailWasSent } from "~/components/account/SendAgain";
import { EmailField, typed } from "~/components/account/fields";
import { useHeadingAt } from "~/components/account/use-heading";
import { useMe } from "~/lib/account";
import { pathTo } from "~/lib/pages";
import { useSession } from "~/lib/session";

import { Agree, Done, t } from "./parts";
import { useLink } from "./use-link";

/**
 * Where the link leads that confirms an address (ACC-2), and without one what comes after signing up:
 * "we sent you an email".
 */
export function VerifyEmailPage(): JSX.Element {
  const { state } = useSession();
  const me = useMe();
  const link = useLink<void, void>({
    mutationFn: (token) => verifyEmail({ token }),
    isRepeatable: true,
    isMine: (before, after) => !before.email_verified_at && !!after.email_verified_at,
  });
  const person = (): Me | undefined => (state() === "signed-in" ? me.data : undefined);
  /** Who is here is known, or could not be found out. */
  const isKnown = (): boolean =>
    state() === "signed-in" ? me.data !== undefined || me.error !== null : state() !== "unknown";
  const step = (): "wait" | "ask" | "done" | "dead" | "confirmed" | "sent" | "guest" => {
    const now = link.step();
    if (now === "ask" || now === "done") return now;
    if (now === "wait" || !isKnown()) return "wait";
    if (person()?.email_verified_at) return "confirmed";
    if (now === "dead") return "dead";
    return person() ? "sent" : "guest";
  };
  // It goes on by itself as well: they confirmed on the phone, and come back to this tab.
  useHeadingAt(() => (step() === "wait" ? undefined : step()));
  const title = (): string => {
    switch (step()) {
      case "done":
      case "confirmed":
        return t("verify.doneTitle");
      case "dead":
        return t("dead.title");
      case "sent":
      case "guest":
        return t("verify.sentTitle");
      default:
        return t("verify.title");
    }
  };
  return (
    <Page title={title()} width="narrow">
      <Switch>
        <Match when={step() === "wait"}>
          <SkeletonLines count={3} />
        </Match>
        <Match when={step() === "ask"}>
          <p>{t("verify.text")}</p>
          <Agree save={link.save} label={t("verify.confirm")} failed={t("verify.failed")} />
        </Match>
        <Match when={step() === "done"}>
          <Done text={t("verify.done")} isOther={link.isOther()} />
        </Match>
        <Match when={step() === "confirmed"}>
          <Done
            text={link.step() === "dead" ? t("verify.already") : t("verify.done")}
            isOther={false}
          />
        </Match>
        <Match when={step() === "sent" || step() === "dead"}>
          <Show when={step() === "dead"}>
            <p class="mb-3">{t("dead.verify")}</p>
          </Show>
          <Show when={person()} fallback={<SendTo />}>
            {(one) => <Sent person={one()} isDead={step() === "dead"} />}
          </Show>
        </Match>
        <Match when={step() === "guest"}>
          <p class="mb-3">{t("verify.guest")}</p>
          <SendTo />
        </Match>
      </Switch>
    </Page>
  );
}

/** For whoever is signed in and has not confirmed yet. */
function Sent(props: { person: Me; isDead: boolean }): JSX.Element {
  const [isChanging, setChanging] = createSignal(false);
  const address = (): string => props.person.pending_email ?? props.person.email;
  return (
    <>
      <Show when={!props.isDead}>
        <p>{t("verify.sent", { email: address() })}</p>
        <p class="mt-3">{t("verify.sentHint")}</p>
      </Show>
      <div class="mt-6 flex flex-col items-start gap-4">
        {/* A new address gets its link where it is changed: that sends the email once more. */}
        <Show when={!props.person.pending_email}>
          <SendAgain mail="verification" email={props.person.email} />
        </Show>
        <Button variant="quiet" class="-ms-3" onClick={() => setChanging(true)}>
          {t("verify.wrongAddress")}
        </Button>
      </div>
      <p class="mt-6">
        {t("verify.meanwhile")}{" "}
        <a href={pathTo("/")} class="text-brand underline underline-offset-2">
          {t("goOn.listen")}
        </a>
      </p>
      <ChangeEmail person={props.person} open={isChanging()} onOpenChange={setChanging} />
    </>
  );
}

/** Nobody is signed in here: says the same whatever address is entered. */
function SendTo(): JSX.Element {
  const [sentTo, setSentTo] = createSignal<string>();
  const send = useApiMutation<string, unknown>({
    isForGuests: true,
    isRepeatable: true,
    mutationFn: (email) => resendVerification({ email }),
    onSuccess: (_, email) => {
      mailWasSent();
      setSentTo(email);
    },
  });
  return (
    <Show
      when={sentTo()}
      fallback={
        <>
          <p>{t("sendTo.text")}</p>
          <Form
            record={newRecord("verification")}
            save={send}
            onSubmit={(fields) => send.mutate(typed(fields, "email").trim())}
            codes={{ invalid_email: { field: "email", text: t("sendTo.invalid") } }}
            autocomplete="on"
            class="form-short mt-6"
          >
            <FormErrors />
            <EmailField autocomplete="username" />
            <FormActions>
              <SubmitButton variant="secondary">{t("sendTo.submit")}</SubmitButton>
            </FormActions>
          </Form>
          <p class="mt-8">
            {t("sendTo.confirmed")}{" "}
            <a href={pathTo("/sign-in")} class="text-brand underline underline-offset-2">
              {t("goOn.signIn")}
            </a>
          </p>
        </>
      }
    >
      {(email) => (
        <>
          <p role="status">{t("sendTo.sent", { email: email() })}</p>
          <div class="mt-6">
            <SendAgain mail="verification" email={email()} />
          </div>
          <p class="mt-4">
            <Button variant="quiet" class="-ms-3" onClick={() => setSentTo(undefined)}>
              {t("sendTo.another")}
            </Button>
          </p>
        </>
      )}
    </Show>
  );
}
