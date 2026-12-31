import { httpStatus, isServer, type JSX } from "@solidjs/web";
import { createSignal, onSettled } from "solid-js";

import { ErrorNotice } from "~/components/ErrorNotice";
import { Page } from "~/components/Page";
import { t } from "~/lib/i18n/t";
import { tryAgain } from "~/lib/release";

interface Failure {
  error: unknown;
  /** Builds the part that broke anew. */
  reset: () => void;
}

/** In the place of a part that broke: says so, and tries again. */
export function PartBroken(props: Failure & { message: string }): JSX.Element {
  const [isBusy, setBusy] = createSignal(false);
  // Caught, so the browser says nothing, and whoever looks for the reason needs it.
  onSettled(() => console.error(props.error));
  const again = async (): Promise<void> => {
    setBusy(true);
    try {
      await tryAgain(props.error, props.reset);
    } finally {
      setBusy(false);
    }
  };
  return <ErrorNotice message={props.message} busy={isBusy()} onRetry={() => void again()} />;
}

/** The same in the place of a whole page. */
export function PageBroken(props: Failure): JSX.Element {
  // A page without what it is about is not kept by anybody, and no search engine takes it for one.
  if (isServer) httpStatus(503);
  return (
    <Page title={t("shell.pageFailedTitle")}>
      <div>
        <PartBroken message={t("shell.pageFailed")} error={props.error} reset={props.reset} />
        {import.meta.env.DEV && (
          <pre class="mt-4 text-small whitespace-pre-wrap">{String(props.error)}</pre>
        )}
      </div>
    </Page>
  );
}
