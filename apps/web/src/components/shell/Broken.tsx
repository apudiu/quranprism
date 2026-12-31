import { headingGetsFocus } from "@qp/app/focus";
import { httpStatus, isServer, type JSX } from "@solidjs/web";
import { onSettled } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Page } from "~/components/Page";
import { t } from "~/lib/i18n/t";
import { partBroke, tryAgain } from "~/lib/release";

/**
 * What the browser finds when it takes over a page that had failed on the server: a page that it was
 * told nothing of. That is no fault of its own, and the server has written down the real one.
 */
const FAILED_BEFORE = /not preloaded before hydration/;

interface Failure {
  error: unknown;
  /** Builds the part that broke anew. */
  reset: () => void;
}

/** In the place of a part that broke: says so, and tries again. */
export function PartBroken(props: Failure & { message: string }): JSX.Element {
  onSettled(() => {
    // Caught, so the browser says nothing, and whoever looks for the reason needs it.
    if (!FAILED_BEFORE.test(String(props.error))) console.error(props.error);
    void partBroke(props.error);
  });
  return <ErrorNotice message={props.message} onRetry={() => tryAgain(props.error, props.reset)} />;
}

/** The same in the place of a whole page. */
export function PageBroken(props: Failure): JSX.Element {
  // A page without what it is about is not kept by anybody, and no search engine takes it for one.
  if (isServer) httpStatus(503);
  const reset = (): void => {
    headingGetsFocus();
    props.reset();
  };
  return (
    <Page title={t("shell.pageFailedTitle")}>
      <div>
        <PartBroken message={t("shell.pageFailed")} error={props.error} reset={reset} />
        {import.meta.env.DEV && (
          <pre class="mt-4 text-small whitespace-pre-wrap">{String(props.error)}</pre>
        )}
      </div>
    </Page>
  );
}
