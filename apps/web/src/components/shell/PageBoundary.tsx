import { SkeletonLines } from "@qp/ui/feedback";
import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import {
  Errored,
  Loading,
  createEffect,
  createMemo,
  createSignal,
  latest,
  onSettled,
} from "solid-js";

import { PAGE } from "~/components/Page";
import { PageBroken } from "~/components/shell/Broken";
import { t } from "~/lib/i18n/t";
import { withoutLanguage } from "~/lib/paths";
import { notePlaces, pageIsComing } from "~/lib/place";

/** In the place of a page of which nothing is known yet. */
export function PageComing(): JSX.Element {
  onSettled(pageIsComing);
  return (
    <div aria-busy="true" class={PAGE}>
      <span class="sr-only">{t("shell.loading")}</span>
      <SkeletonLines count={3} />
    </div>
  );
}

/** So long the old page may stay while the next one gets ready: nobody notices that. */
const SOON_MS = 120;

/**
 * Holds the routed page, so a page that is still loading its code, or that
 * breaks, never takes the header and navigation with it.
 *
 * What is there already takes the place of the old page at once, without a step between: that would
 * make the document short, and Back could not lead to where somebody was. What has to be fetched is
 * announced after a moment. Without that the router would keep the old page until then: the address
 * stays, menus do not open, and a form that was left stands there emptied. The same page in another
 * language stays until that is there.
 */
export function PageBoundary(props: { children: JSX.Element }): JSX.Element {
  const location = useLocation();
  onSettled(notePlaces);
  const [late, setLate] = createSignal(0);
  const page = createMemo(() => withoutLanguage(location.pathname));
  createEffect(
    () => latest(page) !== page(),
    (isComing) => {
      if (!isComing) return;
      const timer = setTimeout(() => setLate((n) => n + 1), SOON_MS);
      return () => clearTimeout(timer);
    },
  );
  return (
    <Errored fallback={(error, reset) => <PageBroken error={error()} reset={reset} />}>
      <Loading on={late()} fallback={<PageComing />}>
        {props.children}
      </Loading>
    </Errored>
  );
}
