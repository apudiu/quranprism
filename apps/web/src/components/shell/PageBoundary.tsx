import { SkeletonLines } from "@qp/ui/feedback";
import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { Errored, Loading } from "solid-js";

import { PAGE } from "~/components/Page";
import { PageBroken } from "~/components/shell/Broken";
import { t } from "~/lib/i18n/t";
import { withoutLanguage } from "~/lib/paths";

/** In the place of a page of which nothing is known yet. */
export function PageComing(): JSX.Element {
  return (
    <div aria-busy="true" class={PAGE}>
      <span class="sr-only">{t("shell.loading")}</span>
      <SkeletonLines count={3} />
    </div>
  );
}

/**
 * Holds the routed page, so a page that is still loading its code, or that
 * breaks, never takes the header and navigation with it.
 *
 * Whoever follows a link leaves the old page at once, also when the script of the
 * next is not there yet. Without `on` the router keeps the old one until then: the
 * address stays, menus do not open, and a form that was left stands there emptied. The same page
 * in another language stays until that is there.
 */
export function PageBoundary(props: { children: JSX.Element }): JSX.Element {
  const location = useLocation();
  return (
    <Errored fallback={(error, reset) => <PageBroken error={error()} reset={reset} />}>
      <Loading on={withoutLanguage(location.pathname)} fallback={<PageComing />}>
        {props.children}
      </Loading>
    </Errored>
  );
}
