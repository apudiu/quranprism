import { NoAccess } from "@qp/ui/feedback";
import { Button } from "@qp/ui/foundation";
import type { JSX } from "@solidjs/web";
import { Show, createEffect, createSignal } from "solid-js";

import { Page } from "~/components/Page";
import { useMe } from "~/lib/account";
import { t } from "~/lib/i18n";
import { replacePage } from "~/lib/page";
import { WEB_APP } from "~/lib/paths";

const LEAVE_AFTER_MS = 10_000;

/**
 * For somebody who can open nothing here (ADM-15): says so, and takes them to the web app. Not at
 * once, and it can be stopped (WCAG 2.2.1): whoever signed in with the wrong account has to sign
 * out here first.
 */
export function NotStaff(): JSX.Element {
  const me = useMe();
  const [isStaying, setStaying] = createSignal(false);
  createEffect(isStaying, (stays) => {
    if (stays) return;
    const timer = setTimeout(() => replacePage(WEB_APP), LEAVE_AFTER_MS);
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
        detail={isStaying() ? undefined : t("notStaff.leaving")}
        action={
          <div class="flex flex-wrap gap-2">
            <Button href={WEB_APP} variant="primary">
              {t("notStaff.go")}
            </Button>
            <Show when={!isStaying()}>
              <Button onClick={() => setStaying(true)}>{t("notStaff.stay")}</Button>
            </Show>
          </div>
        }
      />
    </Page>
  );
}
