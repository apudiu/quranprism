import type { JSX } from "@solidjs/web";
import { Errored, Loading } from "solid-js";

import { PartBroken } from "~/components/shell/Broken";
import { t } from "~/lib/i18n";

/** Around what comes in a file of its own: when that fails, the rest of the page goes on. */
export function Part(props: { fallback?: JSX.Element; children: JSX.Element }): JSX.Element {
  return (
    <Errored
      fallback={(error, reset) => (
        <PartBroken message={t("shell.partFailed")} error={error()} reset={reset} />
      )}
    >
      <Loading fallback={props.fallback}>{props.children}</Loading>
    </Errored>
  );
}
