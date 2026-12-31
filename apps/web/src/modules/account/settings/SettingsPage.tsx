import type { JSX } from "@solidjs/web";
import { Match, Switch } from "solid-js";
import { Button, Section } from "@qp/ui/foundation";
import { SkeletonLines } from "@qp/ui/feedback";
import { useLocation } from "@solidjs/router";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Page } from "~/components/Page";
import { LanguageLinks } from "~/components/shell/LanguageLinks";
import { useMe } from "~/lib/account";
import { comesBack } from "~/lib/return-to";
import { useSession } from "~/lib/session";

import { AccountDetails } from "./AccountDetails";
import { Emails } from "./Emails";
import { SignOuts } from "./SignOuts";
import { t } from "./words";

/** The language for everybody, and the account of whoever has one (ACC-6, NOT-12). */
export function SettingsPage(): JSX.Element {
  const { state, restore } = useSession();
  const me = useMe();
  return (
    <Page title={t("title")} width="narrow">
      <Section title={t("language.title")}>
        <LanguageLinks
          class="flex flex-wrap gap-x-6 gap-y-2"
          linkClass="touch-target inline-flex min-h-11 items-center text-ink-2 hover:text-ink hover:underline md:min-h-8"
        />
      </Section>
      <Switch>
        <Match when={state() === "signed-out"}>
          <Invitation />
        </Match>
        <Match when={state() === "unreachable"}>
          <Section title={t("account.title")}>
            <ErrorNotice message={t("account.unreachable")} onRetry={() => void restore()} />
          </Section>
        </Match>
        <Match when={me.data}>
          {(person) => (
            <>
              <AccountDetails person={person()} />
              <Emails />
              <SignOuts />
            </>
          )}
        </Match>
        <Match when={me.error}>
          {(error) => (
            <Section title={t("account.title")}>
              <ErrorNotice message={t("account.failed")} error={error()} onRetry={me.refetch} />
            </Section>
          )}
        </Match>
        <Match when={true}>
          <Section title={t("account.title")}>
            <SkeletonLines count={3} />
          </Section>
        </Match>
      </Switch>
    </Page>
  );
}

/** Nobody has to have an account, and nothing here asks for one twice. */
function Invitation(): JSX.Element {
  const location = useLocation();
  return (
    <Section title={t("account.title")}>
      <p>{t("guest.text")}</p>
      <p class="mt-4 flex flex-wrap gap-3">
        <Button href={comesBack("/sign-in", location)}>{t("guest.signIn")}</Button>
        <Button href={comesBack("/sign-up", location)} variant="quiet">
          {t("guest.signUp")}
        </Button>
      </p>
    </Section>
  );
}
