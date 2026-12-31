import { replacePage } from "@qp/app/page";
import { NoAccess } from "@qp/ui/feedback";
import { Button } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show, createEffect, createSignal } from "solid-js";

import { Page } from "~/components/Page";
import { useMe } from "~/lib/account";
import { t } from "~/lib/i18n";
import { webApp } from "~/lib/paths";

const LEAVE_AFTER_MS = 10_000;

/**
 * For somebody who can open nothing here (ADM-15): says so, and takes them to the web app. Not at
 * once, and it can be stopped (WCAG 2.2.1): whoever signed in with the wrong account has to sign
 * out here first.
 */
export function NotStaff(): JSX.Element {
  const me = useMe();
  const web = webApp();
  const [isStaying, setStaying] = createSignal(false);
  createEffect(isStaying, (stays) => {
    if (stays || !web) return;
    const timer = setTimeout(() => replacePage(web), LEAVE_AFTER_MS);
    return () => clearTimeout(timer);
  });
  return (
    <Page title={t("notStaff.title")}>
      <NoAccess
        text={
          me.data && !me.data.email_verified_at
            ? t("notStaff.unconfirmed", { email: me.data.email })
            : t("notStaff.text", { email: me.data?.email ?? "" })
        }
        detail={isStaying() || !web ? undefined : t("notStaff.leaving")}
        action={
          web && (
            <div class="flex flex-wrap gap-2">
              <Button href={web} variant="primary">
                {t("notStaff.go")}
              </Button>
              <Show when={!isStaying()}>
                <Button onClick={() => setStaying(true)}>{t("notStaff.stay")}</Button>
              </Show>
            </div>
          )
        }
      />
    </Page>
  );
}
