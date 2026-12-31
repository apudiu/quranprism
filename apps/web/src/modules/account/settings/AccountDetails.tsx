import { cancelEmailChange, type Me } from "@qp/api-client";
import { useApiMutation } from "@qp/app/api-mutation";
import { Button, Definition, DefinitionList, Section } from "@qp/ui/foundation";
import { showToast } from "@qp/ui/overlay";
import type { JSX } from "@solidjs/web";
import { Show, createSignal } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { ChangeEmail } from "~/components/account/ChangeEmail";
import { pathTo } from "~/lib/pages";

import { ChangeName } from "./ChangeName";
import { ChangePassword } from "./ChangePassword";
import { t } from "./words";

/** Name, address and password. Each is changed by itself, in a box. */
export function AccountDetails(props: { person: Me }): JSX.Element {
  const [open, setOpen] = createSignal<"name" | "email" | "password">();
  const box = (which: "name" | "email" | "password") => ({
    get open() {
      return open() === which;
    },
    onOpenChange: (is: boolean) => setOpen(is ? which : undefined),
  });
  const name = box("name");
  const email = box("email");
  const password = box("password");
  return (
    <>
      <Section title={t("account.title")}>
        <DefinitionList>
          <Definition label={t("account.name")}>
            <Row onChange={() => setOpen("name")} label={t("account.changeName")}>
              <span dir="auto">{props.person.name}</span>
            </Row>
          </Definition>
          <Definition label={t("account.email")}>
            <Row onChange={() => setOpen("email")} label={t("account.changeEmail")}>
              <bdi>{props.person.email}</bdi>
            </Row>
            <Show
              when={props.person.pending_email}
              fallback={
                <Show when={!props.person.email_verified_at}>
                  <p class="text-small text-ink-2">
                    {t("account.unconfirmed")}{" "}
                    <a
                      href={pathTo("/verify-email")}
                      class="text-brand underline underline-offset-2"
                    >
                      {t("account.confirm")}
                    </a>
                  </p>
                </Show>
              }
            >
              {(address) => (
                <Pending address={address()} isBoth={!!props.person.email_verified_at} />
              )}
            </Show>
          </Definition>
          <Definition label={t("account.password")}>
            <Row onChange={() => setOpen("password")} label={t("account.changePassword")}>
              <span class="text-ink-2">{t("account.hidden")}</span>
            </Row>
          </Definition>
        </DefinitionList>
      </Section>
      <ChangeName person={props.person} {...name} />
      <ChangeEmail person={props.person} {...email} />
      <ChangePassword person={props.person} {...password} />
    </>
  );
}

/** A value, and beside it the button that changes it: a long value breaks, and the button stays there. */
function Row(props: { label: string; onChange: () => void; children: JSX.Element }): JSX.Element {
  return (
    <div class="flex items-center justify-between gap-x-4">
      <span class="min-w-0">{props.children}</span>
      <Button
        variant="quiet"
        size="small"
        // Its word ends where the lines of the page end, and is never broken.
        class="-me-3 shrink-0"
        aria-label={props.label}
        onClick={() => props.onChange()}
      >
        {t("account.change")}
      </Button>
    </div>
  );
}

/** A new address that still has to be confirmed. */
function Pending(props: { address: string; isBoth: boolean }): JSX.Element {
  const keep = useApiMutation<void, unknown>({
    isRepeatable: true,
    mutationFn: () => cancelEmailChange(),
    onSuccess: () => showToast(t("pending.kept")),
  });
  return (
    <div class="text-small text-ink-2">
      <p>
        {props.isBoth
          ? t("pending.both", { email: props.address })
          : t("pending.one", { email: props.address })}
      </p>
      <Button
        variant="quiet"
        size="small"
        class="-ms-3"
        busy={keep.isPending}
        onClick={() => void keep.mutate()}
      >
        {t("pending.keep")}
      </Button>
      <Show when={keep.error}>
        {(error) => <ErrorNotice message={t("pending.failed")} error={error()} />}
      </Show>
    </div>
  );
}
