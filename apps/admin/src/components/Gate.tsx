import { ErrorState, NoAccess } from "@qp/ui/feedback";
import type { RouteSectionProps } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Match, Switch, type Component } from "solid-js";

import { Page } from "~/components/Page";
import { PageComing } from "~/components/shell/PageBoundary";
import { mayOpen, useMe } from "~/lib/account";
import { t } from "~/lib/i18n";
import type { ModuleRoute } from "~/lib/registry";

/**
 * A page of a module, for those who may open it. Until that is known nothing of it is made, so
 * it asks the API for nothing. The API decides all the same (ACL-5).
 */
export function gate(route: ModuleRoute): Component<RouteSectionProps> {
  const Gated = (props: RouteSectionProps): JSX.Element => {
    const me = useMe();
    const isOpen = (): boolean | undefined => mayOpen(route, me.data);
    return (
      <Switch fallback={<PageComing />}>
        <Match when={isOpen()}>
          <route.component {...props} />
        </Match>
        <Match when={isOpen() === false}>
          <Page title={t("states.noAccess")}>
            <NoAccess text={t("states.noAccessText")} />
          </Page>
        </Match>
        <Match when={me.error}>
          {(error) => (
            <Page title={t("shell.pageFailedTitle")}>
              <ErrorState error={error()} onRetry={() => me.refetch()} />
            </Page>
          )}
        </Match>
      </Switch>
    );
  };
  // The router gets the script ready when somebody points at a link.
  return Object.assign(Gated, { preload: () => route.component.preload?.() });
}
